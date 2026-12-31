import type { Grant } from '@/lib/types';

/** Regras puras de quem pode usar o quê. `allowedTools: null` libera todas, inclusive as que surgirem depois. */

type GrantConnector = Grant['installations'][number];

export interface ScopeItem {
  installationId: string;
  allowedTools: string[] | null;
  allowedEndpoints: string[] | null;
}

const toScope = (item: GrantConnector): ScopeItem => ({
  installationId: item.id,
  allowedTools: item.allowedTools ?? null,
  allowedEndpoints: item.allowedEndpoints ?? null,
});

export const grantConnector = (grant: Grant, installationId: string) => grant.installations.find((item) => item.id === installationId);

export function canUseTool(grant: Grant, installationId: string, tool: string) {
  const item = grantConnector(grant, installationId);
  return Boolean(item && (!item.allowedTools || item.allowedTools.includes(tool)));
}

export function allowedToolCount(grant: Grant, installationId: string, tools: ReadonlySet<string>) {
  const item = grantConnector(grant, installationId);
  if (!item) return 0;
  return item.allowedTools ? item.allowedTools.filter((name) => tools.has(name)).length : tools.size;
}

/** Escopo inteiro da conexão com um conector trocado. A API substitui a lista toda, por isso os outros vão junto. */
export function replaceConnector(grant: Grant, installationId: string, next: ScopeItem | null): ScopeItem[] {
  const others = grant.installations.filter((item) => item.id !== installationId).map(toScope);
  return next ? [...others, next] : others;
}

/** Liga ou desliga uma ferramenta. Sem nenhuma, o conector sai da conexão; o nativo fica, porque também guarda endpoints. */
export function toggleTool(grant: Grant, installationId: string, tool: string, on: boolean, tools: ReadonlySet<string>): ScopeItem | null {
  const item = grantConnector(grant, installationId);
  const allowed = new Set(item ? item.allowedTools ?? tools : []);
  if (on) allowed.add(tool);
  else allowed.delete(tool);
  if (!allowed.size && item?.transport !== 'builtin') return null;
  const all = [...tools].every((name) => allowed.has(name));
  return { installationId, allowedTools: all ? null : [...allowed], allowedEndpoints: item?.allowedEndpoints ?? null };
}
