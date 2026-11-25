-- RESGATE F-005 (PLANO-100 GATE-A) — REVOKE INSERT/UPDATE/DELETE de authenticated em evo.*
-- Origem: branch fix/plan100-h227104-b4-indexes,
--         supabase/migrations/20260820150000_f005_revoke_auth_dml_evo_selected_tables.sql
--         (aplicado em producao em 2026-08-20; o arquivo nunca chegou a `main`).
--
-- Por que esta migration existe: o estado de producao JA e o revogado (33 concessoes
--   de INSERT/UPDATE/DELETE de `authenticated` nas 11 tabelas evolution_* do schema
--   evo foram removidas), mas sem o arquivo um replay/DR a partir deste repo recria
--   as 33 concessoes de escrita em tabelas de PII do WhatsApp.
--
-- Seguranca do apply: REVOKE e idempotente e tabela ausente/renomeada e ignorada
--   (guarda to_regclass), portanto nao falha em replay nem regride runtime.
-- Nao afeta RPCs SECURITY DEFINER (rpc_insert_message, zapp.rpc_boundary_*).
-- O PostgREST expoe somente o schema `zapp` (PGRST_DB_SCHEMAS): nenhum cliente
--   escreve em evo.* direto — evidencia em
--   src/features/integrations/hooks/__tests__/useEvolutionApiIntegration.test.tsx:101
--   e supabase/functions/evolution-credentials/index.ts:45.
--
-- Rollback (origem preservada): snapshot `_grant_snapshot_gatea` (33 linhas).

DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'evolution_messages_wpp2','evolution_contacts','evolution_conversations_wpp2',
    'evolution_conversations','evolution_conversations_default','evolution_conversations_compras',
    'evolution_conversations_financeiro','evolution_conversations_logistica',
    'evolution_conversations_marketing','evolution_messages','evolution_messages_default']
  LOOP
    IF to_regclass(format('evo.%I', t)) IS NOT NULL THEN
      EXECUTE format('REVOKE INSERT, UPDATE, DELETE ON TABLE evo.%I FROM authenticated', t);
    END IF;
  END LOOP;
END
$$;

ALTER DEFAULT PRIVILEGES IN SCHEMA evo REVOKE INSERT, UPDATE, DELETE ON TABLES FROM authenticated;
