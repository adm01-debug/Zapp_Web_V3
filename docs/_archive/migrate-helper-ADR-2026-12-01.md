# ADR — migrate-helper: retirada do repositório (2026-12-01)

**Status:** Aceito — retirada aprovada pelo dono em 2026-12-01 (inclusive a remoção do código).
**Escopo:** segurança de edge functions; pendência aberta desde a auditoria 22D (`docs/audits/AUDITORIA-TECNICA-22D-20261002.md:98`).

## Contexto

`migrate-helper` era uma edge function temporária de "credential recovery" (reintroduzida em
2026-09-10/11, depois de já ter sido removida no PR #666 por chave commitada). Com
`action=credentials` ela devolvia `SUPABASE_SERVICE_ROLE_KEY` e `SUPABASE_DB_URL` a quem tivesse o
cabeçalho `x-access-key` (`supabase/functions/migrate-helper/index.ts:54-55` antes desta remoção).
O próprio cabeçalho do arquivo (`:15-16`) mandava remover a função do volume depois do uso e
rotacionar as credenciais.

## Evidência coletada (2026-12-01)

| Fonte | Resultado |
|---|---|
| `supabase/functions/migrate-helper/index.ts` | `action=credentials` → `service_role` + `db_url` em JSON; proteção única = `MIGRATE_HELPER_ACCESS_KEY` |
| `supabase/functions/main/index.ts` (roteador) | serve `/home/deno/functions/<nome>` por **diretório**; `migrate-helper` não está em `PUBLIC_FNS`, então exige um JWT válido — e a anon key (pública, vai no bundle) é um JWT válido |
| edge-drift-check, run 46643767086 | volume com 124 funções, repo com 122, `MISSING=0` → `migrate-helper` **está no volume** de produção |
| Grep no repo | nenhum chamador (front, outra edge, cron, workflow); só docs, `.env.required`, `.deployignore` e o guard `edge-guard.yml` |

## Decisão executada

1. Removido `supabase/functions/migrate-helper/` (`index.ts` + `__tests__/hardening.test.ts`).
2. `MIGRATE_HELPER_ACCESS_KEY` removida de `supabase/functions/.env.required` (nenhum código a usa mais).
3. `migrate-helper` entrou em `RETIRED_FUNCTIONS` (`infra/edge-deploy/deploy-edge.sh`) para o
   edge-drift-check não acusar ORPHAN eterno enquanto a pasta ainda estiver no volume. O teste
   `infra/edge-deploy/__tests__/edge-orphan-registry.test.sh` passou a exigir esta entrada, este ADR
   e a ausência do diretório no repo (a lista continua nominal — órfão desconhecido segue reportado).
4. Mantidos como guarda: `migrate-helper/` em `supabase/functions/.deployignore` e o bloqueio de
   `[functions.migrate-helper]` em `.github/workflows/edge-guard.yml`.

## Atenção: estar em RETIRED_FUNCTIONS NÃO desliga a função

O roteador `main` serve qualquer diretório existente em `/home/deno/functions`. Enquanto a pasta
`migrate-helper` existir no volume do container `supabase_functions`, a função **continua
respondendo** em produção. O edge-deploy não remove funções órfãs (o `--prune` só limpa `_shared`).
Por isso a retirada só termina com os passos manuais abaixo (ops/dono, na VPS e no painel):

1. **Tirar de circulação:** remover a pasta `migrate-helper` do volume `/home/deno/functions` do
   serviço `supabase_functions` (mover para fora do volume, se quiser guardar cópia) e reiniciar o
   serviço (`docker service update --force supabase_functions`). Se existir linha em
   `ops.edge_function_registry` para `migrate-helper`, marcar `is_active = false` (via migration
   versionada, conforme o fluxo DB-as-source do `AGENTS.md`). Conferir:
   `POST /functions/v1/migrate-helper` → 404 `function_not_found`.
2. **Remover o secret** `MIGRATE_HELPER_ACCESS_KEY` do ambiente do runtime das edge functions
   (env do serviço `supabase_functions` na stack / Portainer).
3. **Rotacionar credenciais** que a função podia entregar:
   - `SUPABASE_SERVICE_ROLE_KEY` (exige gerar novo JWT com o `JWT_SECRET`; se o `JWT_SECRET` for
     trocado, a anon key também muda) — atualizar no env do `supabase_functions`, do Kong/demais
     serviços da stack Supabase que a recebem, nos secrets do GitHub Actions que a usam e em
     integrações externas (n8n, MCPs) que chamam o banco com ela;
   - senha do Postgres usada em `SUPABASE_DB_URL` — atualizar no env do `supabase_functions`, no
     pooler/serviços da stack e em qualquer secret de CI/MCP que conecte com essa senha.

## Se precisar reverter

O código está no histórico do git — `git log --all --full-history -- supabase/functions/migrate-helper/index.ts`.
Reverter exige tirar `migrate-helper` de `RETIRED_FUNCTIONS` e ajustar o teste do registry. Não
reintroduza `action=credentials`: para recuperar credenciais use o acesso administrativo à VPS.
