/**
 * zapp-send-message — testes do alvo e do id de mensagem.
 * Cobre a regra de negócio do caminho único de mensagem interna: telefone de
 * colaborador digitado com máscara/+55 continua funcionando e JID de grupo
 * (`...@g.us`) passa intacto (o que o Bitrix24 não fazia).
 *
 * Rodar: deno test supabase/functions/zapp-send-message/__tests__/normalize.test.ts
 */
import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { extractMessageId, normalizeTarget } from "../index.ts";

Deno.test("normalizeTarget: celular com máscara ganha DDI 55", () => {
  assertEquals(normalizeTarget("(11) 98765-4321"), "5511987654321");
});

Deno.test("normalizeTarget: fixo com 10 dígitos ganha DDI 55", () => {
  assertEquals(normalizeTarget("11 3456-7890"), "551134567890");
});

Deno.test("normalizeTarget: número já com DDI fica intacto", () => {
  assertEquals(normalizeTarget("+55 11 98765-4321"), "5511987654321");
});

Deno.test("normalizeTarget: JID de contato passa intacto", () => {
  assertEquals(normalizeTarget("5511987654321@s.whatsapp.net"), "5511987654321@s.whatsapp.net");
});

Deno.test("normalizeTarget: JID de grupo passa intacto", () => {
  assertEquals(normalizeTarget("120363012345678901@g.us"), "120363012345678901@g.us");
});

Deno.test("extractMessageId: formato Evolution GO (key.id)", () => {
  assertEquals(extractMessageId({ key: { id: "ABC123" } }), "ABC123");
});

Deno.test("extractMessageId: formato data.key.id", () => {
  assertEquals(extractMessageId({ data: { key: { id: "DEF456" } } }), "DEF456");
});

Deno.test("extractMessageId: resposta sem id devolve null", () => {
  assertEquals(extractMessageId({ status: "ok" }), null);
});
