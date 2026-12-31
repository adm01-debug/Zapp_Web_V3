-- ============================================================================
-- 20261201100000_fn_force_autovacuum_restore_no_fuso_do_cron.sql
-- Titulo: fn_force_autovacuum agenda a restauração no fuso do pg_cron (UTC),
--         não no fuso da sessão (restauração ~21 h atrasada)
-- Versao: 20261201100000 · Data: 2026-12-01 · Autor: sessao Claude
-- Tema unico: horário do cron restore_av_* criado por zapp.fn_force_autovacuum
-- Objetos afetados: zapp.fn_force_autovacuum(text, text)
-- Idempotencia: CREATE OR REPLACE (mesma assinatura, mesmo SECURITY DEFINER e
--               search_path; só muda a expressão do schedule)
-- Rollback: reaplicar o §1 de 20260825093000_fn_force_autovacuum_preserva_reloptions.sql
--           (corpo anterior, idêntico exceto pela linha do schedule):
--             to_char(now()+INTERVAL '2 minutes','MI HH24')||' * * *'
-- Refs: docs/DICIONARIO-BANCO.md:799-800 (restore_av_* em `33 00`) ×
--       docs/db/CRONS.md:81 (analyze_critical_tables `31 3 * * *`)
-- ============================================================================
--
-- CAUSA:
--   O corpo vigente formata o "agora + 2 min" com to_char(now(), 'MI HH24') no
--   TimeZone da sessão (America/Sao_Paulo, UTC-3), mas o pg_cron lê o schedule
--   em cron.timezone (padrão GMT). O analyze_critical_tables roda 03:31 UTC
--   = 00:31 local → agenda '33 00' → o pg_cron executa às 00:33 UTC, ~21 h
--   depois. Nesse intervalo a tabela fica com o tuning agressivo
--   (scale_factor=0.0001, threshold=0, cost_delay=2) em vez de 2 min.
--
-- CORRECAO:
--   now() AT TIME ZONE <cron.timezone> (fallback 'UTC') antes do to_char: o
--   horário agendado passa a ser o do relógio que o pg_cron usa, qualquer que
--   seja o TimeZone da sessão que chamou a função. Nada mais muda no corpo.
--
-- Jobs restore_av_* já agendados com o horário errado não precisam de ação:
-- rodam uma vez no próximo 00:33 UTC e se desagendam (cron.unschedule).
-- ============================================================================

CREATE OR REPLACE FUNCTION zapp.fn_force_autovacuum(p_schema text, p_table text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'zapp'
    AS $$
DECLARE
  v_relid oid; v_dead int; v_live int; v_relkind char;
  v_all     text[] := '{}';
  v_saved   text[] := '{}';   -- reloptions de vacuum vigentes ('nome=valor')
  v_set     text[] := '{}';   -- partes SET do comando restaurador
  v_reset   text[] := '{}';   -- nomes sem valor previo (restaurar = RESET)
  v_restore text := '';
  v_opt text; v_name text;
BEGIN
  IF p_schema NOT IN ('public','zapp','evo') THEN
    RETURN jsonb_build_object('error','schema_not_allowed','schema',p_schema);
  END IF;
  SELECT c.oid, c.relkind, coalesce(c.reloptions, '{}')
    INTO v_relid, v_relkind, v_all
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = p_schema AND c.relname = p_table;
  IF v_relid IS NULL THEN
    RETURN jsonb_build_object('error','table_not_found','table',p_schema||'.'||p_table);
  END IF;
  IF v_relkind != 'r' THEN
    RETURN jsonb_build_object('error','not_a_table','relkind',v_relkind,'table',p_schema||'.'||p_table);
  END IF;

  -- captura os 3 reloptions de vacuum VIGENTES (o que sera restaurado)
  FOREACH v_opt IN ARRAY v_all LOOP
    v_name := split_part(v_opt, '=', 1);
    IF v_name IN ('autovacuum_vacuum_scale_factor',
                  'autovacuum_vacuum_threshold',
                  'autovacuum_vacuum_cost_delay') THEN
      v_saved := v_saved || array[v_opt];
    END IF;
  END LOOP;
  v_reset := ARRAY['autovacuum_vacuum_scale_factor',
                   'autovacuum_vacuum_threshold',
                   'autovacuum_vacuum_cost_delay'];
  FOREACH v_opt IN ARRAY v_saved LOOP
    v_set   := v_set || array[v_opt];
    v_reset := array_remove(v_reset, split_part(v_opt, '=', 1));
  END LOOP;

  SELECT n_dead_tup, n_live_tup INTO v_dead, v_live FROM pg_stat_user_tables WHERE relid = v_relid;
  EXECUTE 'ANALYZE '||p_schema||'.'||quote_ident(p_table);
  IF v_dead > 0 THEN
    EXECUTE format('ALTER TABLE %I.%I SET (autovacuum_vacuum_scale_factor=0.0001, autovacuum_vacuum_threshold=0, autovacuum_vacuum_cost_delay=2)', p_schema, p_table);
    -- comando restaurador: volta aos valores SALVOS (RESET so onde nao havia)
    IF array_length(v_set, 1) > 0 THEN
      v_restore := v_restore || format('ALTER TABLE %I.%I SET (%s); ', p_schema, p_table, array_to_string(v_set, ', '));
    END IF;
    IF array_length(v_reset, 1) > 0 THEN
      v_restore := v_restore || format('ALTER TABLE %I.%I RESET (%s); ', p_schema, p_table, array_to_string(v_reset, ', '));
    END IF;
    -- O pg_cron interpreta o schedule no fuso cron.timezone (padrão GMT), não no
    -- TimeZone da sessão: converte o "daqui a 2 min" para esse fuso antes de formatar.
    PERFORM cron.schedule(
      'restore_av_'||p_schema||'_'||p_table,
      to_char((now() AT TIME ZONE coalesce(nullif(current_setting('cron.timezone', true), ''), 'UTC'))
              + INTERVAL '2 minutes', 'MI HH24')||' * * *',
      v_restore || format('SELECT cron.unschedule(''restore_av_%s_%s'');', p_schema, p_table)
    );
  END IF;
  RETURN jsonb_build_object(
    'analyzed',true,'table',p_schema||'.'||p_table,
    'dead_tuples_before',v_dead,'live_tuples',v_live,
    'autovacuum_triggered',v_dead>0,'restore_scheduled',v_dead>0,
    'saved_reloptions',v_saved,
    'restore_command',v_restore,
    'note',CASE WHEN v_dead>0 THEN 'ANALYZE + scale_factor=0.0001 + threshold=0. Restaura valores PREVIOS em 2min (nunca defaults cegos).' ELSE 'ANALYZE feito. Sem dead tuples.' END
  );
EXCEPTION WHEN OTHERS THEN
  RETURN jsonb_build_object('error',SQLERRM,'table',p_schema||'.'||p_table);
END;
$$;
