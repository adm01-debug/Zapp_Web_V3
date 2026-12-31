/**
 * Regression test — alertas operacionais saem pelo Zapp, não pelo Bitrix24.
 *
 * Defeito (ordem do dono, 2026-12-14): `zapp.fn_send_bitrix_alert` — chamada
 * pelos monitores fn_check_evolution_jid_health e fn_check_evolution_pipeline_health
 * — postava em `<webhook>/im.message.add.json` com BB-code ([B]…[/B]) para o
 * usuário do Bitrix. Era a única mensagem viva por Bitrix em produção.
 * Além disso o corpo antigo usava `zapp.evolution_alert_cooldown`, tabela que
 * não existe (o cooldown real está em evo.evolution_alert_cooldown).
 *
 * Rodar: deno test --allow-read supabase/migrations/__tests__/alertas-operacionais-saem-pelo-zapp.test.ts
 */
import { assert, assertMatch } from "jsr:@std/assert";

const FUNCAO = await Deno.readTextFile(
  new URL("../20261214190000_alertas_operacionais_saem_pelo_zapp.sql", import.meta.url),
);
const TABELA = await Deno.readTextFile(
  new URL("../20261214190100_creates_zapp_internal_alert_cooldown.sql", import.meta.url),
);
const SEM_COMENTARIO = FUNCAO.replace(/--[^\n]*/g, "");

Deno.test("não fala mais com o Bitrix24", () => {
  assert(!/im\.message\.add/i.test(SEM_COMENTARIO), "ainda chama im.message.add do Bitrix24");
  assert(!/bitrix24_webhook_alerts_url|bitrix24_alert_recipient_user_id/.test(SEM_COMENTARIO), "ainda lê os segredos do Bitrix24");
  assert(!/\[B\]|\[\/B\]/.test(SEM_COMENTARIO), "mensagem ainda usa BB-code do Bitrix24");
});

Deno.test("usa o caminho de envio que já existe no Zapp (outbox + dispatcher), sem porta nova", () => {
  // Porta oficial do Zapp é a edge evolution-notification-dispatcher (PRs #4014/#4017).
  assertMatch(SEM_COMENTARIO, /\/functions\/v1\/evolution-notification-dispatcher'/);
  assert(!/zapp-send-message/.test(SEM_COMENTARIO), "voltou a apontar para uma edge que não existe");
  // Enfileira exatamente no vocabulário consumido pelo dispatcher.
  assertMatch(SEM_COMENTARIO, /INSERT INTO zapp\.evolution_notifications/);
  assertMatch(SEM_COMENTARIO, /ARRAY\['whatsapp_promo'\]/);
  assertMatch(SEM_COMENTARIO, /INSERT INTO zapp\.evolution_notification_outbox \(notification_id, channel, payload, status\)/);
  assertMatch(SEM_COMENTARIO, /'whatsapp_promo',\s*\n\s*jsonb_build_object\(/);
  // Destinatário explícito no payload: resolveWhatsAppNumber lê metadata.number.
  assertMatch(SEM_COMENTARIO, /'number', v_recipient_norm/);
  assertMatch(SEM_COMENTARIO, /'Authorization', 'Bearer ' \|\| v_service_key/);
});

Deno.test("normaliza telefone para DDI 55 e preserva JID de grupo", () => {
  assertMatch(SEM_COMENTARIO, /position\('@' in v_recipient_norm\) = 0/);
  assertMatch(SEM_COMENTARIO, /length\(v_recipient_norm\) IN \(10, 11\)/);
  assertMatch(SEM_COMENTARIO, /'55' \|\| v_recipient_norm/);
});

Deno.test("mantém assinatura, cooldown, bypass de escalada e histórico", () => {
  assertMatch(
    SEM_COMENTARIO,
    /FUNCTION zapp\.fn_send_bitrix_alert\(p_alert_key text, p_severity text, p_title text, p_message text, p_payload jsonb DEFAULT '\{\}'::jsonb, p_force_send boolean DEFAULT false, p_cooldown_min integer DEFAULT 30\)/,
  );
  assertMatch(SEM_COMENTARIO, /v_severity_rank <= v_last_rank/);
  assertMatch(SEM_COMENTARIO, /AND NOT p_force_send/);
  assertMatch(SEM_COMENTARIO, /INSERT INTO zapp\.evolution_alerts \(alert_type, severity, title, message, payload\)/);
  assertMatch(SEM_COMENTARIO, /'zapp_dispatch'/);
});

Deno.test("cooldown vive na tabela criada pela migration irmã, não em zapp.evolution_alert_cooldown", () => {
  assert(!/zapp\.evolution_alert_cooldown/.test(SEM_COMENTARIO), "ainda referencia a tabela inexistente");
  assertMatch(SEM_COMENTARIO, /zapp\.zapp_internal_alert_cooldown/);
  assertMatch(TABELA, /CREATE TABLE IF NOT EXISTS zapp\.zapp_internal_alert_cooldown \(\s*\n\s*alert_key\s+text PRIMARY KEY/);
  assertMatch(TABELA, /CREATE INDEX IF NOT EXISTS zapp_internal_alert_cooldown_last_sent_idx/);
});

Deno.test("sem destinatário configurado continua em dry-run (não quebra o monitor)", () => {
  assertMatch(SEM_COMENTARIO, /v_dispatch_status := 'dry_run_no_secret'/);
  assertMatch(SEM_COMENTARIO, /IF v_recipient IS NULL OR btrim\(v_recipient\) = '' THEN/);
});
