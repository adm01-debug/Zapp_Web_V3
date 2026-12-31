-- ============================================================================
-- 20261214190100_creates_zapp_internal_alert_cooldown.sql
-- Titulo: cria zapp.zapp_internal_alert_cooldown (cooldown dos alertas internos)
-- Versao: 20261214190100 · Data: 2026-12-14 · Autor: sessao Claude
-- Tema unico: tabela de cooldown usada por zapp.fn_send_bitrix_alert
-- Objetos afetados: zapp.zapp_internal_alert_cooldown (nova)
-- Idempotencia: CREATE TABLE IF NOT EXISTS + CREATE INDEX IF NOT EXISTS
-- Rollback: DROP TABLE IF EXISTS zapp.zapp_internal_alert_cooldown;
-- ============================================================================
--
-- CAUSA: o corpo anterior de `zapp.fn_send_bitrix_alert` (arquivo
-- 20260815160000_decouple_e38_multi_functions.sql) lia e gravava
-- `zapp.evolution_alert_cooldown`, tabela que NÃO existe no schema zapp — o
-- cooldown real vive em `evo.evolution_alert_cooldown`, exposto só pelas RPCs
-- de contrato `evo.rpc_boundary_cooldown_get/_clear` (sem colunas de contagem).
-- A migration seguinte (20261214190000) reescreve a função e grava o cooldown
-- aqui, então a tabela nasce antes de ser usada.
--
-- Sem RLS: o schema zapp é backend-only (não exposto no PostgREST — decisão D0
-- de 2026-07-03); o acesso é do service_role (edge/dispatcher) e de funções
-- SECURITY DEFINER. Nenhum grant para anon/authenticated é criado aqui.
-- ============================================================================

CREATE TABLE IF NOT EXISTS zapp.zapp_internal_alert_cooldown (
  alert_key            text PRIMARY KEY,
  last_severity        text NOT NULL,
  last_severity_rank   smallint NOT NULL DEFAULT 0,
  consecutive_count    integer NOT NULL DEFAULT 1,
  last_sent_at         timestamptz NOT NULL DEFAULT now(),
  last_payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
  cooldown_minutes     integer NOT NULL DEFAULT 30,
  last_dispatch_status text,
  updated_at           timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE zapp.zapp_internal_alert_cooldown IS
  'Janela de cooldown por alert_key dos alertas internos (zapp.fn_send_bitrix_alert). Guarda a severidade, a contagem de repetições e o status do último despacho (zapp_dispatch / dry_run_no_secret / send_failed: …).';

COMMENT ON COLUMN zapp.zapp_internal_alert_cooldown.consecutive_count IS
  'Quantas vezes seguidas a mesma severidade foi despachada para este alert_key.';

CREATE INDEX IF NOT EXISTS zapp_internal_alert_cooldown_last_sent_idx
  ON zapp.zapp_internal_alert_cooldown (last_sent_at DESC);
