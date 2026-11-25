/**
 * Regression test — REVOKE de DML (INSERT/UPDATE/DELETE) de `authenticated` nas
 * tabelas `evolution_*` do schema evo (F-005 / PLANO-100 GATE-A).
 *
 * Defeito coberto: o REVOKE foi aplicado em producao em 2026-08-20, mas o arquivo
 * de migration nunca chegou a `main` (ficou so na branch
 * `fix/plan100-h227104-b4-indexes`). Sem o arquivo, um replay/DR a partir deste
 * repo recria as 33 concessoes de escrita em tabelas de PII do WhatsApp.
 *
 * Assercoes ancoradas de proposito: o teste NAO aceita "existe a palavra REVOKE
 * no arquivo" nem nome de tabela citado em comentario — os comentarios sao
 * descartados antes das checagens e cada tabela e conferida dentro do literal do
 * array consumido pelo LOOP.
 *
 * Rodar: deno test --allow-read supabase/migrations/__tests__/resgate-f005-revoke-evo-dml.test.ts
 */
import { assert, assertMatch } from "jsr:@std/assert";

const RAW = await Deno.readTextFile(
  new URL("../20260928300000_resgate_f005_revoke_auth_dml_evo.sql", import.meta.url),
);

const SQL = RAW.split("\n")
  .map((linha) => (linha.trim().startsWith("--") ? "" : linha))
  .join("\n");

const TABELAS = [
  "evolution_messages_wpp2",
  "evolution_contacts",
  "evolution_conversations_wpp2",
  "evolution_conversations",
  "evolution_conversations_default",
  "evolution_conversations_compras",
  "evolution_conversations_financeiro",
  "evolution_conversations_logistica",
  "evolution_conversations_marketing",
  "evolution_messages",
  "evolution_messages_default",
];

Deno.test("F-005: revoga INSERT/UPDATE/DELETE de authenticated em cada uma das 11 tabelas evo.*", () => {
  assertMatch(
    SQL,
    /REVOKE\s+INSERT,\s*UPDATE,\s*DELETE\s+ON\s+TABLE\s+evo\.%I\s+FROM\s+authenticated/,
    "o corpo do LOOP precisa revogar os 3 privilegios de escrita em evo.%I para authenticated",
  );
  for (const tabela of TABELAS) {
    assert(
      new RegExp(`'${tabela}'`).test(SQL),
      `tabela ${tabela} ausente do array do LOOP`,
    );
  }
  const noArray = SQL.match(/'evolution_[a-z0-9_]+'/g) ?? [];
  assert(
    new Set(noArray).size === TABELAS.length,
    `array do LOOP deve ter exatamente ${TABELAS.length} tabelas distintas, achou ${new Set(noArray).size}`,
  );
});

Deno.test("F-005: fecha a porta de novas tabelas, nao quebra em replay e nao tira leitura", () => {
  assertMatch(
    SQL,
    /ALTER\s+DEFAULT\s+PRIVILEGES\s+IN\s+SCHEMA\s+evo\s+REVOKE\s+INSERT,\s*UPDATE,\s*DELETE\s+ON\s+TABLES\s+FROM\s+authenticated\s*;/,
    "sem ALTER DEFAULT PRIVILEGES, particoes/tabelas novas voltam a nascer gravaveis por authenticated",
  );
  assertMatch(
    SQL,
    /to_regclass\s*\(/,
    "REVOKE sem guarda de existencia falha em replay quando a tabela foi renomeada/removida",
  );
  assert(
    !/REVOKE\s+SELECT/.test(SQL),
    "o fix nao deve remover leitura: as assinaturas realtime dependem de SELECT em evo.*",
  );
  assert(
    !/\bGRANT\b/i.test(SQL),
    "o fix nao deve conceder nada — apenas revogar escrita de authenticated",
  );
});
