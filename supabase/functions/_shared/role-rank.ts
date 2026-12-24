/**
 * Níveis de papel, do lado do servidor.
 *
 * A hierarquia é a MESMA já documentada e usada no front em
 * `src/features/auth/hooks/useUserRole.ts` (dev > admin > manager > supervisor
 * > agent, com `special_agent` valendo o mesmo que `agent`). Até o componente
 * `promo-acessos` existir e ser a fonte única, esta é a cópia do servidor —
 * módulo puro, sem import, para ser testável sem banco nem rede.
 *
 * Para que serve: decidir se quem chama uma função pode criar/alterar alguém
 * com o papel pedido. Sem isso, um supervisor conseguia criar um admin.
 */
export type PapelConhecido = 'dev' | 'admin' | 'manager' | 'supervisor' | 'agent' | 'special_agent';

export const NIVEL_DO_PAPEL: Record<PapelConhecido, number> = {
  dev: 5,
  admin: 4,
  manager: 3,
  supervisor: 2,
  agent: 1,
  special_agent: 1,
};

/** Papel desconhecido vale 0: nunca autoriza nada por desconhecimento. */
export function nivelDoPapel(papel: string | null | undefined): number {
  if (!papel) return 0;
  return NIVEL_DO_PAPEL[papel as PapelConhecido] ?? 0;
}

/** Nível de quem acumula mais de um papel: o maior deles. */
export function nivelDoChamador(papeis: ReadonlyArray<string | null | undefined>): number {
  return papeis.reduce((maior, p) => Math.max(maior, nivelDoPapel(p)), 0);
}

/**
 * Pode criar/atribuir `papelPedido`?
 *
 * Regra: só papel de nível ABAIXO do seu. A exceção é o próprio nível, e só a
 * partir de admin: alguém tem de poder provisionar outro admin, e `dev` não
 * empresta nível em produção (E51, `useUserRole.ts`) — com a regra literal
 * "recusa quando for maior OU IGUAL" ninguém conseguiria criar um admin e a
 * única saída seria o painel do Supabase.
 *
 * Então: supervisor cria agent; supervisor NÃO cria supervisor, manager nem
 * admin; admin cria agent, supervisor, manager e admin, mas NÃO dev.
 */
export function podeAtribuirPapel(nivelChamador: number, papelPedido: string | null | undefined): boolean {
  const pedido = nivelDoPapel(papelPedido);
  if (pedido === 0 || nivelChamador === 0) return false;
  if (pedido < nivelChamador) return true;
  return pedido === nivelChamador && nivelChamador >= NIVEL_DO_PAPEL.admin;
}
