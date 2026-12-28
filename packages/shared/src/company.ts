/** Limite do nome da company; o banco guarda VARCHAR(80). */
export const COMPANY_NAME_MAX = 80;

export const COMPANY_ROLES = ['owner', 'admin', 'member'] as const;
export type CompanyRole = (typeof COMPANY_ROLES)[number];

/** Ações de gestão que `canManage` (packages/core) decide. A lista é a única fonte dos nomes. */
export const MANAGE_ACTIONS = [
  'invite_member',
  'remove_member',
  'manage_teams',
  'manage_grants',
  'manage_resources',
  'promote_admin',
  'demote_admin',
  'remove_admin',
  'transfer_ownership',
  'rename_company',
] as const;
export type ManageAction = (typeof MANAGE_ACTIONS)[number];

/** Resultado de `canManage` para cada ação; a tela só desenha o que for `true`. */
export type ManageCapabilities = Record<ManageAction, boolean>;

export const USE_RESOURCE_KINDS = ['mcp', 'api', 'skill'] as const;
export type UseResourceKind = (typeof USE_RESOURCE_KINDS)[number];

/** Resposta de `GET /api/company`. */
export interface CompanyView {
  id: string;
  name: string;
  role: CompanyRole;
  can: ManageCapabilities;
  createdAt: string;
}
