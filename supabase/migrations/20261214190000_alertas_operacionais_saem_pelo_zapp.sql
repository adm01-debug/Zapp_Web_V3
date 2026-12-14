-- ============================================================================
-- 20261214190000_alertas_operacionais_saem_pelo_zapp.sql
-- Titulo: alertas operacionais do Zapp saem pelo WhatsApp (Zapp), nao pelo Bitrix24
-- Versao: 20261214190000 · Data: 2026-12-14 · Autor: sessao Claude
-- Tema unico: transporte de `zapp.fn_send_bitrix_alert`
-- Objetos afetados: zapp.fn_send_bitrix_alert(text,text,text,text,jsonb,boolean,integer)
-- Idempotencia: CREATE OR REPLACE (mesma assinatura, mesmos parametros, mesmos
--               defaults; so muda o miolo do despacho e do log)
-- Rollback: reaplicar o §1 de
--           docs/history/migrations-archive/20260815160000_decouple_e38_multi_functions.sql
--           (corpo anterior, identico exceto pelo bloco "Dispatch" e pelo
--            alert_type 'bitrix_dispatch')
-- ============================================================================
--
-- CAUSA (ordem do dono, 2026-12-14): toda mensagem aos colaboradores da PROMO
-- BRINDES deve sair pelo Zapp — contato individual e grupo de trabalho. A unica
-- mensagem viva por Bitrix24 em producao era justamente esta funcao: os monitores
-- `zapp.fn_check_evolution_jid_health` e `zapp.fn_check_evolution_pipeline_health`
-- chamam `fn_send_bitrix_alert`, que fazia `net.http_post` em
-- `<webhook>/im.message.add.json` com BB-code para o usuario do Bitrix.
--
-- CORRECAO (sem porta nova de envio): o mesmo corpo (mesma assinatura, mesmo
-- cooldown por alert_key com bypass de escalada, mesmo historico em
-- zapp.evolution_alerts, mesmas chaves de retorno) passa a enfileirar a mensagem
-- no caminho de notificacao que JA existe no Zapp:
--
--   zapp.evolution_notifications  (channels_sent = {whatsapp_promo})
--        -> zapp.evolution_notification_outbox  (channel 'whatsapp_promo')
--        -> edge `evolution-notification-dispatcher` (claim + Evolution sendText)
--
-- O dispatcher e acionado por `extensions.http_post` com Bearer do service_role
-- lido do Vault (mesmo padrao do tick `csat-dispatch-tick`). Nao foi criada
-- nenhuma edge/rota nova: a #4014 (transporte) e a #4017 (endereco por
-- colaborador/grupo) continuam sendo as portas oficiais do Zapp, e esta funcao
-- consome o dispatcher que elas alimentam.
--
-- A formatacao vira texto de WhatsApp (sem BB-code). O cooldown passa a ser
-- gravado em `zapp.zapp_internal_alert_cooldown` (a tabela
-- `zapp.evolution_alert_cooldown` citada pelo corpo antigo nao existe: o
-- cooldown real vive em `evo.evolution_alert_cooldown`, acessado pelas RPCs de
-- contrato `evo.rpc_boundary_cooldown_get/_clear` — a tabela e regravada aqui em
-- zapp porque precisa de colunas de contagem que a de evo nao tem).
--
-- Destinatarios (Vault):
--   zapp_internal_alert_recipient  — obrigatorio; telefone (com/sem +55) ou JID
--                                    `...@g.us` para o grupo de trabalho.
-- A instancia WhatsApp usada e a do dispatcher (`evolution_instance_name` do
-- Vault, default `wpp2`) — a mesma instancia precisa estar no grupo.
-- Sem destinatario configurado -> status 'dry_run_no_secret' (nada e enviado,
-- nada quebra) exatamente como antes. As chaves antigas
-- bitrix24_webhook_alerts_url / bitrix24_alert_recipient_user_id deixam de ser
-- lidas por esta funcao.
--
-- Chamadores existentes nao mudam (mesma assinatura). O `alert_type` gravado
-- em zapp.evolution_alerts passa de 'bitrix_dispatch' para 'zapp_dispatch'
-- (o valor 'bitrix_dispatch' sobrevive apenas no dry-run, para nao quebrar
-- consultas historicas).
-- ============================================================================

CREATE OR REPLACE FUNCTION zapp.fn_send_bitrix_alert(p_alert_key text, p_severity text, p_title text, p_message text, p_payload jsonb DEFAULT '{}'::jsonb, p_force_send boolean DEFAULT false, p_cooldown_min integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'zapp', 'evo', 'monitoring', 'public', 'extensions'
AS $function$
DECLARE
  v_severity_rank   smallint;
  v_last_rank       smallint;
  v_last_sent_at    timestamptz;
  v_last_severity   text;
  v_consecutive     integer;
  v_recipient       text;
  v_recipient_norm  text;
  v_priority        text;
  v_service_key     text;
  v_dry_run         boolean := false;
  v_skip_reason     text := NULL;
  v_emoji           text;
  v_formatted_msg   text;
  v_http_status     integer;
  v_alert_id        uuid;
  v_notification_id uuid;
  v_outbox_id       bigint;
  v_outbox_status   text;
  v_outbox_error    text;
  v_dispatch_status text;
  v_alert_type      text;
  v_result          jsonb;
  v_now             timestamptz := now();
  v_now_brt         text;
BEGIN
  -- Input validation
  IF p_alert_key IS NULL OR p_alert_key = '' THEN
    RAISE EXCEPTION 'alert_key is required';
  END IF;
  IF p_severity IS NULL OR p_severity = '' THEN
    RAISE EXCEPTION 'severity is required';
  END IF;

  v_severity_rank := zapp.fn_severity_rank(p_severity);
  v_now_brt := to_char(v_now AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI:SS') || ' BRT';

  -- Cooldown check (com escalation bypass)
  SELECT last_severity_rank, last_sent_at, last_severity, consecutive_count
    INTO v_last_rank, v_last_sent_at, v_last_severity, v_consecutive
  FROM zapp.zapp_internal_alert_cooldown
  WHERE alert_key = p_alert_key;

  IF v_last_rank IS NOT NULL AND NOT p_force_send THEN
    -- Mesma severidade ou downgrade, dentro da janela de cooldown -> skip
    IF v_severity_rank <= v_last_rank
       AND v_now - v_last_sent_at < make_interval(mins => p_cooldown_min) THEN
      v_skip_reason := format('cooldown_active: %s remaining',
        make_interval(mins => p_cooldown_min) - (v_now - v_last_sent_at));
      RETURN jsonb_build_object(
        'dispatched', false,
        'skip_reason', v_skip_reason,
        'alert_key', p_alert_key,
        'severity', p_severity,
        'cooldown_until', v_last_sent_at + make_interval(mins => p_cooldown_min)
      );
    END IF;
  END IF;

  -- Destino: WhatsApp interno (colaborador ou grupo de trabalho) via Zapp
  BEGIN
    v_recipient := zapp.fn_get_vault_secret('zapp_internal_alert_recipient');
  EXCEPTION WHEN OTHERS THEN
    v_recipient := NULL;
  END;

  IF v_recipient IS NULL OR btrim(v_recipient) = '' THEN
    v_dry_run := true;
    v_dispatch_status := 'dry_run_no_secret';
  ELSE
    -- JID (ex.: 1203630...@g.us) passa intacto; telefone vira so digitos e
    -- ganha o DDI 55 quando vier sem ele (10/11 digitos = DDD + numero).
    v_recipient_norm := btrim(v_recipient);
    IF position('@' in v_recipient_norm) = 0 THEN
      v_recipient_norm := regexp_replace(v_recipient_norm, '[^0-9]', '', 'g');
      IF length(v_recipient_norm) IN (10, 11) THEN
        v_recipient_norm := '55' || v_recipient_norm;
      END IF;
    END IF;
    IF v_recipient_norm = '' THEN
      v_dry_run := true;
      v_dispatch_status := 'dry_run_no_secret';
    END IF;
  END IF;

  -- Format message (texto de WhatsApp — sem BB-code do Bitrix)
  v_emoji := CASE
    WHEN v_severity_rank >= 3 THEN '🚨'
    WHEN v_severity_rank = 2 THEN '🟠'
    WHEN v_severity_rank = 1 THEN '⚠️'
    ELSE 'ℹ️'
  END;

  v_formatted_msg := format(
    E'%s *%s* · Pipeline ZAPP\n\n*📌 %s*\n\n%s\n\n_🔑 alert_key:_ %s\n_🕐 %s_\n_🌎 supabase.atomicabr.com.br_',
    v_emoji,
    upper(p_severity),
    coalesce(p_title, '(sem título)'),
    coalesce(p_message, '(sem mensagem)'),
    p_alert_key,
    v_now_brt
  );

  -- Enfileira na outbox de notificacao existente e aciona o dispatcher.
  IF NOT v_dry_run THEN
    -- fn_severity_rank devolve 0..3 (0=info/low, 1=warning/medium,
    -- 2=error/high, 3=critical); mapeia para o vocabulario de priority do
    -- Zapp (low|normal|high|urgent) usado pelo priority_filter do dispatcher.
    v_priority := CASE
      WHEN v_severity_rank >= 3 THEN 'urgent'
      WHEN v_severity_rank = 2 THEN 'high'
      WHEN v_severity_rank = 1 THEN 'normal'
      ELSE 'low'
    END;

    INSERT INTO zapp.evolution_notifications
      (notification_type, title, message, priority, channels_sent, status, metadata)
    VALUES (
      'operational_alert',
      left(coalesce(p_title, '(sem título)'), 255),
      v_formatted_msg,
      v_priority,
      ARRAY['whatsapp_promo'],
      'pending_external',
      jsonb_build_object(
        'alert_key', p_alert_key,
        'severity', p_severity,
        'source', 'fn_send_bitrix_alert'
      )
    )
    RETURNING id INTO v_notification_id;

    INSERT INTO zapp.evolution_notification_outbox (notification_id, channel, payload, status)
    VALUES (
      v_notification_id,
      'whatsapp_promo',
      jsonb_build_object(
        'notification_id', v_notification_id,
        'notification_type', 'operational_alert',
        'title', left(coalesce(p_title, '(sem título)'), 255),
        'message', v_formatted_msg,
        'priority', v_priority,
        'metadata', jsonb_build_object(
          'number', v_recipient_norm,
          'priority', v_priority,
          'source', 'fn_send_bitrix_alert',
          'alert_key', p_alert_key,
          'severity', p_severity
        )
      ),
      'pending'
    )
    RETURNING id INTO v_outbox_id;

    SELECT decrypted_secret INTO v_service_key
    FROM vault.decrypted_secrets
    WHERE name = 'supabase_service_role_key';

    IF v_service_key IS NULL OR v_service_key = '' THEN
      v_dispatch_status := 'enqueued_no_service_key';
    ELSE
      BEGIN
        SELECT r.status_code INTO v_http_status
        FROM extensions.http_post(
          url := 'https://supabase.atomicabr.com.br/functions/v1/evolution-notification-dispatcher',
          body := jsonb_build_object('limit', 25),
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || v_service_key
          ),
          timeout_milliseconds := 8000
        ) AS r;
      EXCEPTION WHEN OTHERS THEN
        v_http_status := NULL;
      END;

      SELECT status, last_error INTO v_outbox_status, v_outbox_error
      FROM zapp.evolution_notification_outbox
      WHERE id = v_outbox_id;

      v_dispatch_status := CASE
        WHEN v_outbox_status = 'sent' THEN 'sent'
        WHEN v_outbox_status = 'failed' THEN 'failed: ' || coalesce(v_outbox_error, 'sem detalhe')
        WHEN v_http_status IS NULL THEN 'queued'
        WHEN v_http_status >= 400 THEN 'queued: http_' || v_http_status::text
        ELSE 'queued'
      END;
    END IF;
  END IF;

  v_alert_type := CASE WHEN v_dry_run THEN 'bitrix_dispatch' ELSE 'zapp_dispatch' END;

  -- Always log in evolution_alerts
  INSERT INTO zapp.evolution_alerts (alert_type, severity, title, message, payload)
  VALUES (
    v_alert_type,
    p_severity,
    p_title,
    p_message,
    p_payload
      || jsonb_build_object(
        'alert_key', p_alert_key,
        'dispatch_status', v_dispatch_status,
        'dry_run', v_dry_run,
        'http_status', v_http_status,
        'channel', 'zapp_whatsapp',
        'recipient_kind', CASE WHEN position('@' in coalesce(v_recipient_norm, '')) > 0 THEN 'group' ELSE 'contact' END,
        'notification_id', v_notification_id,
        'outbox_id', v_outbox_id,
        'outbox_status', v_outbox_status,
        'severity_rank', v_severity_rank,
        'sent_at', v_now,
        'formatted_msg', v_formatted_msg
      )
  )
  RETURNING id INTO v_alert_id;

  -- Upsert cooldown
  INSERT INTO zapp.zapp_internal_alert_cooldown
    (alert_key, last_severity, last_severity_rank, consecutive_count, last_sent_at,
     last_payload, cooldown_minutes, last_dispatch_status, updated_at)
  VALUES
    (p_alert_key, p_severity, v_severity_rank, 1, v_now,
     p_payload, p_cooldown_min, v_dispatch_status, v_now)
  ON CONFLICT (alert_key) DO UPDATE SET
    last_severity = EXCLUDED.last_severity,
    last_severity_rank = EXCLUDED.last_severity_rank,
    consecutive_count = CASE
      WHEN zapp_internal_alert_cooldown.last_severity = EXCLUDED.last_severity
      THEN zapp_internal_alert_cooldown.consecutive_count + 1
      ELSE 1
    END,
    last_sent_at = EXCLUDED.last_sent_at,
    last_payload = EXCLUDED.last_payload,
    cooldown_minutes = EXCLUDED.cooldown_minutes,
    last_dispatch_status = EXCLUDED.last_dispatch_status,
    updated_at = EXCLUDED.updated_at;

  v_result := jsonb_build_object(
    'dispatched', NOT v_dry_run AND v_dispatch_status = 'sent',
    'dry_run', v_dry_run,
    'alert_id', v_alert_id,
    'http_status', v_http_status,
    'dispatch_status', v_dispatch_status,
    'channel', 'zapp_whatsapp',
    'notification_id', v_notification_id,
    'outbox_id', v_outbox_id,
    'severity', p_severity,
    'severity_rank', v_severity_rank,
    'alert_key', p_alert_key,
    'sent_at', v_now,
    'formatted_msg_preview', left(v_formatted_msg, 200)
  );

  RETURN v_result;
END $function$;

COMMENT ON FUNCTION zapp.fn_send_bitrix_alert(text, text, text, text, jsonb, boolean, integer) IS
  'Nome legado mantido por compatibilidade. Enfileira alerta operacional na outbox de notificacao do Zapp (zapp.evolution_notifications -> zapp.evolution_notification_outbox, canal whatsapp_promo) e aciona a edge evolution-notification-dispatcher — contato ou grupo (@g.us); destinatario em Vault zapp_internal_alert_recipient. Nao usa mais Bitrix24.';
