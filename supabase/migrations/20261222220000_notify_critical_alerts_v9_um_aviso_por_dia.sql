-- ============================================================================
-- 20261222220000_notify_critical_alerts_v9_um_aviso_por_dia.sql
-- Titulo: alerta critico repetido avisa no maximo uma vez a cada 24 h
-- Versao: 20261222220000 · Data: 2026-12-22 · Autor: sessao Claude
-- Tema unico: repeticao dos avisos de ops.fn_notify_critical_alerts (cron 84)
-- Objetos afetados: ops.fn_notify_critical_alerts()
-- Idempotencia: CREATE OR REPLACE (mesma assinatura, mesmo SECURITY DEFINER e
--               search_path, mesmos canais e mesmas mensagens)
-- Rollback: reaplicar o PASSO 2 de
--           20260817260004_fix_cron_84_notify_critical_alerts_v8.sql (corpo v8)
-- ============================================================================
--
-- CAUSA (lido em producao em 22/12/2026, 21h53 BRT):
--   Os monitores gravam uma linha nova em zapp.evolution_alerts a cada rodada
--   enquanto o problema continua (o dedup de insercao, zapp.fn_dedup_alert, so
--   segura 15 min). O cron 84 (2-59/5) avisa cada linha critica nova pelos 3
--   canais. Nas ultimas 24 h foram 79 avisos de 5 alertas que nao mudaram:
--     cron_critical_missing (jobid 466) 49 · wpp2_disconnection 16 ·
--     pipeline_silent 5 · license_heartbeat 5 · qrcode_required 4.
--   Na Resend isso deu 76 e-mails em 24 h (amostra de 20-21/12/2026) e ajudou
--   a estourar a cota mensal da conta.
--
-- CORRECAO:
--   Antes de avisar, a funcao confere se o mesmo alerta (alert_type + jobid +
--   instance do payload) ja foi avisado nas ultimas 24 h. Se foi, pula. Alerta
--   novo (outro tipo, outro job, outra instancia) avisa na hora, como antes.
--   Problema que continua aberto volta a avisar uma vez por dia.
--   A fila passa a ser lida do mais novo para o mais antigo, para o lembrete
--   diario levar a ocorrencia mais recente; o teto de 5 avisos por rodada fica.
--   Vale para os 3 canais (WhatsApp, webhook externo e e-mail), que saem do
--   mesmo laco. Nenhuma tabela, view, coluna ou cron muda.
--
-- O que NAO muda: a origem dos alertas. Os monitores seguem gravando o
-- historico completo em zapp.evolution_alerts.
-- ============================================================================

CREATE OR REPLACE FUNCTION ops.fn_notify_critical_alerts()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'ops', 'zapp', 'evo', 'pg_catalog'
AS $function$
DECLARE
  v_cfg        record;
  v_alert      record;
  v_resend_key text;
  v_resend_url text;
  v_ext_url    text;
  v_sent       int := 0;
  v_repetidos  int := 0;
  v_conn_ok    boolean := false;
BEGIN
  SELECT * INTO v_cfg FROM ops.notification_config WHERE id=1 AND enabled;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok',false,'reason','config_ausente_ou_desabilitada');
  END IF;

  -- v8: TODAS as leituras via resolver NULL-safe (secret corrompido = canal pulado)
  v_resend_key := ops.fn_get_vault_secret('resend_api_key');
  v_ext_url    := ops.fn_get_vault_secret('external_notification_url');
  v_resend_url := COALESCE(ops.fn_get_vault_secret('resend_api_url'), 'https://api.resend.com');

  -- Verificar se wpp2 esta conectado (guard de sessao)
  SELECT (wc.status='connected' AND wc.updated_at > now()-interval '10 minutes')
  INTO v_conn_ok
  FROM zapp.whatsapp_connections wc
  WHERE wc.instance_name = coalesce(v_cfg.instance,'wpp2')
  LIMIT 1;

  FOR v_alert IN
    SELECT * FROM ops.pending_critical_alerts
    WHERE notified_at IS NULL
    ORDER BY created_at DESC
  LOOP
    -- No maximo 5 avisos por rodada (antes: LIMIT 5 na consulta).
    EXIT WHEN v_sent >= 5;

    -- v9: o mesmo alerta (tipo + jobid + instancia) ja avisado nas ultimas 24 h
    -- nao avisa de novo. A linha fica com notified_at NULL (nao foi avisada) e
    -- sai da fila sozinha quando resolve ou passa das 48 h da view.
    IF EXISTS (
      SELECT 1
      FROM zapp.evolution_alerts a
      WHERE a.alert_type = v_alert.alert_type
        AND a.severity   = 'critical'
        AND a.id        <> v_alert.id
        AND a.notified_at > now() - interval '24 hours'
        AND a.created_at  > now() - interval '72 hours'
        AND coalesce(a.payload->>'jobid','')    = coalesce(v_alert.payload->>'jobid','')
        AND coalesce(a.payload->>'instance','') = coalesce(v_alert.payload->>'instance','')
    ) THEN
      v_repetidos := v_repetidos + 1;
      CONTINUE;
    END IF;

    -- Canal WhatsApp (via porta unica ops.fn_provider_call — E85)
    IF coalesce(v_conn_ok, false) THEN
      PERFORM ops.fn_provider_call('POST', '/message/sendText/'||v_cfg.instance,
        jsonb_build_object(
          'number', v_cfg.target_jid,
          'text',   chr(128680)||' *ALERTA CRITICO ZAPP WEBB*'||chr(10)||chr(10)
                    ||'*'||coalesce(v_alert.title,v_alert.alert_type)||'*'||chr(10)
                    ||coalesce(v_alert.message,'')||chr(10)||chr(10)
                    ||chr(9200)||' '||to_char(v_alert.created_at AT TIME ZONE 'America/Sao_Paulo','DD/MM HH24:MI')
                    ||chr(10)||'#'||v_alert.alert_type),
        5000);
    END IF;

    -- Canal webhook externo
    IF v_ext_url IS NOT NULL AND v_ext_url <> '' THEN
      PERFORM net.http_post(
        url     := v_ext_url,
        headers := jsonb_build_object('Content-Type','application/json'),
        body    := jsonb_build_object(
          'severity',   'critical',
          'alert_type', v_alert.alert_type,
          'message',    coalesce(v_alert.message,''),
          'title',      coalesce(v_alert.title,v_alert.alert_type),
          'created_at', v_alert.created_at::text,
          'source',     'fn_notify_critical_alerts_v8'),
        params  := '{}',
        timeout_milliseconds := 5000
      );
    END IF;

    -- Canal email Resend
    IF v_resend_key IS NOT NULL THEN
      PERFORM net.http_post(
        url     := v_resend_url || '/emails',
        headers := jsonb_build_object('Authorization','Bearer '||v_resend_key,'Content-Type','application/json'),
        body    := jsonb_build_object(
          'from',    'AtomicaBR Alertas <alertas@promobrindes.com.br>',
          'to',      ARRAY['ti@promobrindes.com.br'],
          'subject', chr(128680)||' [CRITICO] '||coalesce(v_alert.title,v_alert.alert_type),
          'html',    '<div style=\"font-family:Arial,sans-serif\">'
                     ||'<div style=\"background:#c0392b;padding:16px;border-radius:6px 6px 0 0\">'
                     ||'<h2 style=\"color:#fff;margin:0\">Alerta Critico ZAP WEBB</h2></div>'
                     ||'<div style=\"padding:20px;border:1px solid #ddd\">'
                     ||'<p><b>Tipo:</b> '||coalesce(v_alert.alert_type,'?')||'</p>'
                     ||'<p><b>Titulo:</b> '||coalesce(v_alert.title,'?')||'</p>'
                     ||'<p><b>Mensagem:</b><br>'||replace(coalesce(v_alert.message,'?'),chr(10),'<br>')||'</p>'
                     ||'<hr><p style=\"color:#999;font-size:12px\">'
                     ||to_char(v_alert.created_at AT TIME ZONE 'America/Sao_Paulo','DD/MM/YYYY HH24:MI:SS')
                     ||' BRT — ops.fn_notify_critical_alerts v9</p></div></div>'),
        params  := '{}',
        timeout_milliseconds := 10000
      );
    END IF;

    -- Marcar como notificado na VIEW (propaga para zapp.evolution_alerts)
    UPDATE ops.pending_critical_alerts
    SET notified_at = now()
    WHERE id = v_alert.id;

    v_sent := v_sent + 1;
  END LOOP;

  RETURN jsonb_build_object(
    'ok',           true,
    'sent',         v_sent,
    'repetidos_24h', v_repetidos,
    'wpp_session',  v_conn_ok,
    'triple_channel', true,
    'version',      'v9-um-aviso-por-dia-20261222'
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('ok',false,'error',SQLERRM,'version','v9');
END $function$;

REVOKE EXECUTE ON FUNCTION ops.fn_notify_critical_alerts() FROM PUBLIC, anon;
