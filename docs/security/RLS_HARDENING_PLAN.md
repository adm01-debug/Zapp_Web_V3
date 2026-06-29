# Plano de Endurecimento de RLS / SECURITY DEFINER — ZAPP-WEB v3

> **NÃO aplicar correção em massa às cegas.** Reescrever 236 `USING(true)` sem
> conhecer o modelo de tenant pode **derrubar produção** (lockout ou exposição).
> Este plano usa o estado VIVO como fonte da verdade.

## Superfície (baseline da auditoria de migrations, confirmar com `audit_rls.sql`)
| Achado | Ocorrências (migrations) |
|---|---|
| `USING (true)` | ~236 |
| `WITH CHECK (true)` | ~117 |
| `SECURITY DEFINER` (total) | ~628 |
| `SECURITY DEFINER` com `SET search_path` | ~579 → **~49 faltando** |

## Passo a passo (idealiza→realiza, com checkpoint humano)
1. **Medir o real:** rodar `docs/security/audit_rls.sql` na base viva. O nº de
   migrations ≠ nº de objetos vivos (policies são criadas/dropadas ao longo do tempo).
2. **Classificar por sensibilidade** as tabelas listadas em (1): públicas-OK
   (ex.: catálogos read-only) vs. sensíveis (auth, mensagens, pagamentos, tenant).
3. **Definir o predicado de tenant** com o Jorge/Pink (ex.: `org_id = auth.jwt()->>'org_id'`).
4. **Migration corretiva ÚNICA** (append-only, nova) — template:

```sql
-- supabase/migrations/<timestamp>_rls_hardening.sql  (REVISAR antes de aplicar)
BEGIN;

-- Exemplo: tabela sensível 'messages' (ajustar predicado ao modelo real)
ALTER POLICY "messages_select" ON public.messages
  USING ( org_id = (auth.jwt() ->> 'org_id')::uuid );          -- era USING (true)

ALTER POLICY "messages_write" ON public.messages
  WITH CHECK ( org_id = (auth.jwt() ->> 'org_id')::uuid );      -- era WITH CHECK (true)

-- SECURITY DEFINER sem search_path: fixar para evitar privilege escalation
ALTER FUNCTION public.<funcao>(<args>) SET search_path = public, pg_temp;

COMMIT;
```
5. **Backup antes** (`pg_dump` da policy/função alvo) — padrão `_backup_rls_<data>`.
6. **Aplicar em staging primeiro**, rodar a suíte e2e (auth/inbox/pagamento), só então produção.
7. **`SECURITY DEFINER`:** varrer os ~49 sem `search_path` e aplicar
   `SET search_path = public, pg_temp` em lote controlado.

## Critério de pronto
- `audit_rls.sql` consulta (1) retorna **0** linhas em tabelas sensíveis.
- consulta (4) retorna **0** linhas.
- e2e de auth/RLS/webhook/pagamento verde em staging.
