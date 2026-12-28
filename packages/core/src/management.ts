import { COMPANY_ROLES, MANAGE_ACTIONS, type CompanyRole, type ManageAction, type ManageCapabilities } from '@plugway/shared';

/** Promover, rebaixar, remover admin, transferir e renomear são só do dono; as demais ações aceitam dono ou admin. */
const OWNER_ONLY: ReadonlySet<ManageAction> = new Set<ManageAction>([
  'promote_admin',
  'demote_admin',
  'remove_admin',
  'transfer_ownership',
  'rename_company',
]);

/**
 * Ponto único da pergunta "este papel pode executar esta ação de gestão?" (RN-COMP-04).
 * Nega por padrão: papel ou ação desconhecidos, entrada inválida e exceções resultam em `false`.
 */
export function canManage(request: unknown): boolean {
  try {
    const { role, action } = request as { role: unknown; action: unknown };
    if (!COMPANY_ROLES.includes(role as CompanyRole) || !MANAGE_ACTIONS.includes(action as ManageAction)) return false;
    if (role === 'owner') return true;
    if (role === 'admin') return !OWNER_ONLY.has(action as ManageAction);
  } catch {
    return false;
  }
  return false;
}

/** O resultado de `canManage` para todas as ações, que a API entrega e a tela usa para decidir o que desenhar. */
export function manageCapabilities(role: unknown): ManageCapabilities {
  return Object.fromEntries(MANAGE_ACTIONS.map((action) => [action, canManage({ role, action })])) as ManageCapabilities;
}
