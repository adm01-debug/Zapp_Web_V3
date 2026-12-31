/**
 * Regression test — fn_force_autovacuum agenda o restore_av_* no fuso do pg_cron.
 *
 * Defeito: to_char(now()+2min, 'MI HH24') no TimeZone da sessão (America/Sao_Paulo)
 * virava schedule lido pelo pg_cron em cron.timezone (GMT) — a restauração do
 * tuning agressivo rodava ~21 h depois (jobs restore_av_* em `33 00` para uma
 * chamada às 03:31 UTC; docs/DICIONARIO-BANCO.md:799-800).
 * Medido em Postgres 15 + pg_cron 1.6 descartável (sessão America/Sao_Paulo):
 * corpo antigo agendou `59 09`, esperado `59 12` (UTC); corpo novo agendou `59 12`
 * e o pg_cron restaurou os reloptions ~1 min depois, desagendando o job.
 *
 * Rodar: deno test --allow-read supabase/migrations/__tests__/fn-force-autovacuum-restore-fuso-cron.test.ts
 */
import { assert, assertMatch } from "jsr:@std/assert";

const MIG = await Deno.readTextFile(
  new URL("../20261201100000_fn_force_autovacuum_restore_no_fuso_do_cron.sql", import.meta.url),
);
const SEM_COMENTARIO = MIG.replace(/--[^\n]*/g, "");

Deno.test("schedule do restore é calculado no fuso do pg_cron, não no da sessão", () => {
  assertMatch(
    SEM_COMENTARIO,
    /to_char\(\(now\(\) AT TIME ZONE coalesce\(nullif\(current_setting\('cron\.timezone', true\), ''\), 'UTC'\)\)\s*\+ INTERVAL '2 minutes', 'MI HH24'\)/,
  );
  assert(
    !/to_char\(now\(\)\s*\+\s*INTERVAL '2 minutes'/i.test(SEM_COMENTARIO),
    "to_char(now()+2min) usa o fuso da sessão — reintroduz o atraso de ~21 h",
  );
});

Deno.test("preserva SECURITY DEFINER, search_path fixo e o restaurador por valores salvos", () => {
  assertMatch(SEM_COMENTARIO, /LANGUAGE plpgsql SECURITY DEFINER\s+SET search_path TO 'zapp'/);
  assertMatch(SEM_COMENTARIO, /array_to_string\(v_set, ', '\)/);
  assertMatch(SEM_COMENTARIO, /array_remove\(v_reset, split_part\(v_opt, '=', 1\)\)/);
  assertMatch(SEM_COMENTARIO, /SELECT cron\.unschedule\(''restore_av_%s_%s''\)/);
});

Deno.test("rollback documentado no cabeçalho", () => {
  assertMatch(MIG, /^-- Rollback: reaplicar o §1 de 20260825093000_fn_force_autovacuum_preserva_reloptions\.sql/m);
});
