/**
 * Regression test — ops.fn_notify_critical_alerts v9 não repete o mesmo aviso.
 *
 * Defeito: o cron 84 avisava cada linha crítica nova de zapp.evolution_alerts.
 * Os monitores gravam uma linha por rodada enquanto o problema continua, então
 * o mesmo alerta saía dezenas de vezes por dia (lido em produção em 22/12/2026:
 * 79 avisos em 24 h para 5 alertas que não mudaram; 49 só do
 * cron_critical_missing jobid 466).
 * Medido em Postgres 16 descartável com o corpo v8 e o v9: 6 linhas do mesmo
 * alerta geraram 6 e-mails no v8 e 1 no v9; alerta de outro jobid/instância
 * avisou na hora; 25 h depois do último aviso o v9 avisou de novo, 1 vez, a
 * linha mais recente; teto de 5 avisos por rodada mantido.
 *
 * Rodar: deno test --allow-read supabase/migrations/__tests__/notify-critical-alerts-um-aviso-por-dia.test.ts
 */
import { assert, assertMatch } from "jsr:@std/assert";

const MIG = await Deno.readTextFile(
  new URL("../20261222220000_notify_critical_alerts_v9_um_aviso_por_dia.sql", import.meta.url),
);
const SEM_COMENTARIO = MIG.replace(/--[^\n]*/g, "");

Deno.test("mesmo alerta já avisado nas últimas 24 h é pulado antes de qualquer canal", () => {
  const pulo = SEM_COMENTARIO.indexOf("a.notified_at > now() - interval '24 hours'");
  const primeiroCanal = SEM_COMENTARIO.indexOf("ops.fn_provider_call(");
  assert(pulo > 0, "falta a checagem de aviso nas últimas 24 h");
  assert(pulo < primeiroCanal, "a checagem precisa vir antes do primeiro canal de envio");
  assertMatch(
    SEM_COMENTARIO,
    /IF EXISTS \(\s*SELECT 1\s+FROM zapp\.evolution_alerts a[\s\S]+?\) THEN\s+v_repetidos := v_repetidos \+ 1;\s+CONTINUE;\s+END IF;/,
  );
});

Deno.test("a identidade do alerta é tipo + jobid + instância, sem contar a própria linha", () => {
  assertMatch(SEM_COMENTARIO, /a\.alert_type = v_alert\.alert_type/);
  assertMatch(SEM_COMENTARIO, /a\.id\s+<> v_alert\.id/);
  assertMatch(
    SEM_COMENTARIO,
    /coalesce\(a\.payload->>'jobid',''\)\s+= coalesce\(v_alert\.payload->>'jobid',''\)/,
  );
  assertMatch(
    SEM_COMENTARIO,
    /coalesce\(a\.payload->>'instance',''\) = coalesce\(v_alert\.payload->>'instance',''\)/,
  );
});

Deno.test("linha pulada não é marcada como avisada e o teto de 5 por rodada continua", () => {
  assertMatch(SEM_COMENTARIO, /EXIT WHEN v_sent >= 5;/);
  assertMatch(SEM_COMENTARIO, /ORDER BY created_at DESC\s+LOOP/);
  const marcacoes = SEM_COMENTARIO.match(/SET notified_at = now\(\)/g) ?? [];
  assert(marcacoes.length === 1, "notified_at só pode ser gravado no caminho que realmente avisou");
  assert(
    SEM_COMENTARIO.indexOf("CONTINUE;") < SEM_COMENTARIO.indexOf("SET notified_at = now()"),
    "o pulo precisa sair do laço antes de marcar notified_at",
  );
});

Deno.test("preserva SECURITY DEFINER, search_path fixo, canais e o REVOKE", () => {
  assertMatch(
    SEM_COMENTARIO,
    /LANGUAGE plpgsql\s+SECURITY DEFINER\s+SET search_path TO 'ops', 'zapp', 'evo', 'pg_catalog'/,
  );
  assertMatch(SEM_COMENTARIO, /ops\.fn_get_vault_secret\('resend_api_key'\)/);
  assertMatch(SEM_COMENTARIO, /url\s+:= v_resend_url \|\| '\/emails'/);
  assertMatch(
    SEM_COMENTARIO,
    /REVOKE EXECUTE ON FUNCTION ops\.fn_notify_critical_alerts\(\) FROM PUBLIC, anon;/,
  );
});

Deno.test("rollback documentado no cabeçalho", () => {
  assertMatch(MIG, /^-- Rollback: reaplicar o PASSO 2 de$/m);
  assertMatch(MIG, /^--\s+20260817260004_fix_cron_84_notify_critical_alerts_v8\.sql \(corpo v8\)$/m);
});
