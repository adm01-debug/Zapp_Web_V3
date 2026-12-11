/**
 * E009 — create-user recusa papel de nível igual ou acima de quem chama.
 *
 * Antes: `requireAdminOrSupervisor` deixava supervisor entrar e o papel vinha
 * do corpo sem nenhuma comparação de nível, então um supervisor criava um
 * admin no sistema que concentra a conversa com o cliente.
 *
 * Aqui tem duas camadas: a regra de nível (módulo puro) e a leitura do
 * `index.ts`, que prova que o portão está no caminho e ANTES de criar o
 * usuário no GoTrue (o mesmo jeito de testar de
 * `supabase/functions/evolution-api/__tests__/_helpers.ts`).
 */
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { NIVEL_DO_PAPEL, nivelDoChamador, nivelDoPapel, podeAtribuirPapel } from "../../_shared/role-rank.ts";

const FONTE = new URL("../index.ts", import.meta.url);
const fonte = await Deno.readTextFile(FONTE);

// --- a hierarquia ------------------------------------------------------------

Deno.test("a hierarquia é a mesma do front (dev > admin > manager > supervisor > agent)", () => {
  assert(NIVEL_DO_PAPEL.dev > NIVEL_DO_PAPEL.admin);
  assert(NIVEL_DO_PAPEL.admin > NIVEL_DO_PAPEL.manager);
  assert(NIVEL_DO_PAPEL.manager > NIVEL_DO_PAPEL.supervisor);
  assert(NIVEL_DO_PAPEL.supervisor > NIVEL_DO_PAPEL.agent);
  assertEquals(nivelDoPapel("special_agent"), nivelDoPapel("agent"));
});

Deno.test("papel desconhecido, vazio ou nulo vale 0 e não autoriza nada", () => {
  for (const p of ["", "root", "ADMIN", null, undefined]) {
    assertEquals(nivelDoPapel(p), 0, `papel ${String(p)}`);
    assertEquals(podeAtribuirPapel(nivelDoChamador([p]), "agent"), false);
  }
  // Nível 0 (sem papel nenhum) não cria nem agent.
  assertEquals(podeAtribuirPapel(0, "agent"), false);
});

Deno.test("quem acumula papéis vale pelo maior", () => {
  assertEquals(nivelDoChamador(["agent", "admin"]), NIVEL_DO_PAPEL.admin);
  assertEquals(nivelDoChamador(["agent", "supervisor", "lixo"]), NIVEL_DO_PAPEL.supervisor);
  assertEquals(nivelDoChamador([]), 0);
});

Deno.test("supervisor não cria supervisor, manager, admin nem dev — só agent", () => {
  const sup = nivelDoChamador(["supervisor"]);
  assertEquals(podeAtribuirPapel(sup, "admin"), false);
  assertEquals(podeAtribuirPapel(sup, "manager"), false);
  assertEquals(podeAtribuirPapel(sup, "supervisor"), false);
  assertEquals(podeAtribuirPapel(sup, "dev"), false);
  assertEquals(podeAtribuirPapel(sup, "agent"), true);
  assertEquals(podeAtribuirPapel(sup, "special_agent"), true);
});

Deno.test("admin cria até admin, mas não dev", () => {
  const adm = nivelDoChamador(["admin"]);
  for (const p of ["agent", "special_agent", "supervisor", "manager", "admin"]) {
    assertEquals(podeAtribuirPapel(adm, p), true, `admin deveria criar ${p}`);
  }
  assertEquals(podeAtribuirPapel(adm, "dev"), false);
});

Deno.test("manager não cria admin nem manager", () => {
  const mgr = nivelDoChamador(["manager"]);
  assertEquals(podeAtribuirPapel(mgr, "admin"), false);
  assertEquals(podeAtribuirPapel(mgr, "manager"), false);
  assertEquals(podeAtribuirPapel(mgr, "supervisor"), true);
});

// --- o portão no caminho da função ------------------------------------------

Deno.test("index.ts chama o portão de nível ANTES de criar o usuário no GoTrue", () => {
  const iPortao = fonte.indexOf("podeAtribuirPapel(");
  const iCria = fonte.indexOf("auth.admin.createUser(");
  assert(iPortao > 0, "create-user não chama podeAtribuirPapel");
  assert(iCria > 0, "create-user não chama auth.admin.createUser");
  assert(iPortao < iCria, "o portão de nível roda depois de criar o usuário");
});

Deno.test("a recusa é 403 com code papel_acima_do_chamador", () => {
  const m = fonte.match(/errorEnvelope\(\s*'papel_acima_do_chamador',[^)]*?,\s*403/s);
  assert(m, "não achei a recusa 403 com code papel_acima_do_chamador");
});

Deno.test("a recusa grava a trilha em audit_logs com o ator e o papel pedido", () => {
  const i = fonte.indexOf("podeAtribuirPapel(");
  const trecho = fonte.slice(i, fonte.indexOf("auth.admin.createUser("));
  assert(trecho.includes('from("audit_logs")'), "a recusa não grava em audit_logs");
  assert(trecho.includes("user_create_denied_role_above_caller"), "sem a ação da recusa");
  assert(trecho.includes("papel_pedido"), "a trilha não diz qual papel foi pedido");
  assert(trecho.includes("authed.user.id"), "a trilha não guarda quem tentou");
});

Deno.test("o nível de quem chama vem do banco, não do corpo do pedido", () => {
  const i = fonte.indexOf("nivelDoChamador(");
  const antes = fonte.slice(0, i);
  assert(antes.includes('from("user_roles")'), "o nível não é lido de user_roles");
  assert(antes.includes('.eq("user_id", authed.user.id)'), "o nível não é o do usuário autenticado");
  // E o papel pedido nunca decide o próprio nível.
  assert(!/nivelDoChamador\([^)]*body/.test(fonte), "o nível do chamador saiu do corpo do pedido");
});
