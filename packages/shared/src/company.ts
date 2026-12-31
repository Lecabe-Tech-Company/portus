/** Limite do nome da company; o banco guarda VARCHAR(80). */
export const COMPANY_NAME_MAX = 80;

export type CompanyNameCheck = { ok: true; name: string } | { ok: false; message: string };

/**
 * Valida o nome com a mesma contagem do banco (caracteres, não unidades UTF-16): API, core e tela
 * usam esta função para que um nome aceito em um lugar nunca seja recusado em outro.
 */
export function checkCompanyName(raw: unknown): CompanyNameCheck {
  const name = typeof raw === 'string' ? raw.trim() : '';
  const length = Array.from(name).length;
  if (length < 1) return { ok: false, message: 'Informe o nome da company' };
  if (length > COMPANY_NAME_MAX) return { ok: false, message: `Use até ${COMPANY_NAME_MAX} caracteres` };
  if (/[\u0000-\u001f\u007f]/.test(name)) return { ok: false, message: 'Use só caracteres que podem ser impressos' };
  if (/\p{Cs}/u.test(name)) return { ok: false, message: 'Use só caracteres que podem ser impressos' };
  return { ok: true, name };
}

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
