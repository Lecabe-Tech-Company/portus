import { COMPANY_ROLES, MANAGE_ACTIONS, type CompanyRole, type ManageAction, type ManageCapabilities } from '@plugway/shared';

/**
 * Papéis que podem cada ação, escritos um a um: acrescentar uma ação a `MANAGE_ACTIONS` não compila
 * até alguém decidir os papéis dela, então nenhuma ação nova nasce liberada para admin por omissão (RN-COMP-04).
 */
const ALLOWED_ROLES: Record<ManageAction, readonly CompanyRole[]> = {
  invite_member: ['owner', 'admin'],
  remove_member: ['owner', 'admin'],
  manage_teams: ['owner', 'admin'],
  manage_grants: ['owner', 'admin'],
  manage_resources: ['owner', 'admin'],
  promote_admin: ['owner'],
  demote_admin: ['owner'],
  remove_admin: ['owner'],
  transfer_ownership: ['owner'],
  rename_company: ['owner'],
};

/**
 * Ponto único da pergunta "este papel pode executar esta ação de gestão?" (RN-COMP-04).
 * Nega por padrão: papel ou ação desconhecidos, entrada inválida e exceções resultam em `false`.
 */
export function canManage(request: unknown): boolean {
  try {
    const { role, action } = request as { role: unknown; action: unknown };
    if (!COMPANY_ROLES.includes(role as CompanyRole) || !MANAGE_ACTIONS.includes(action as ManageAction)) return false;
    return ALLOWED_ROLES[action as ManageAction].includes(role as CompanyRole);
  } catch {
    return false;
  }
}

/** O resultado de `canManage` para todas as ações, que a API entrega e a tela usa para decidir o que desenhar. */
export function manageCapabilities(role: CompanyRole): ManageCapabilities {
  return Object.fromEntries(MANAGE_ACTIONS.map((action) => [action, canManage({ role, action })])) as ManageCapabilities;
}
