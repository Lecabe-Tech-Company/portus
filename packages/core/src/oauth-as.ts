/**
 * Contrato entre o authorization server (apps/mcp) e a tela de consentimento (apps/web + apps/api).
 * Pedidos e codes vivem no Redis com TTL curto.
 */
export const OAUTH_REQUEST_TTL_SEC = 10 * 60;
export const OAUTH_CODE_TTL_SEC = 5 * 60;
export const OAUTH_ACCESS_TTL_SEC = 60 * 60;
export const OAUTH_REFRESH_TTL_SEC = 90 * 24 * 3600;

export const oauthRequestKey = (id: string) => `oauth:req:${id}`;
export const oauthCodeKey = (code: string) => `oauth:code:${code}`;

export interface PendingAuthorization {
  clientId: string;
  clientName: string | null;
  redirectUri: string;
  codeChallenge: string;
  state?: string;
  scopes: string[];
  resource?: string;
}

export interface GrantInstallationScope {
  installationId: string;
  /** null = todas as tools; array = apenas as tools listadas. */
  allowedTools: string[] | null;
  /** null = todos os endpoints REST da instalação; array = apenas os IDs listados (builtin). */
  allowedEndpoints?: string[] | null;
}

export interface IssuedCode extends PendingAuthorization {
  userId: string;
  installationIds: string[];
  /** Quando presente, define allowedTools por instalação (substitui installationIds). */
  installationScopes?: GrantInstallationScope[];
  skillIds?: string[];
  grantName: string;
  /** Quando true (e o dono for admin), libera o MCP administrativo "plugway-admin" via list_mcp_tools/call_mcp_tool. */
  allowAdminTools?: boolean;
}

export function buildRedirect(redirectUri: string, params: Record<string, string | undefined>) {
  const url = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, v);
  return url.toString();
}
