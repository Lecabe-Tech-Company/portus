import { toolRisk } from '@/lib/categorize';
import type { EndpointScopeSummary, Grant, GrantScopeEntry, GrantScopeMap, HttpMethod, InstallationStatus, InstallationSummary, ToolSummary, Transport } from '@/lib/types';

/** Conector como os seletores de acesso precisam dele. */
export interface PickerItem {
  id: string;
  slug: string;
  name: string;
  logoUrl?: string | null;
  transport?: Transport;
  status: InstallationStatus;
  toolCount?: number;
  tools?: ToolSummary[];
  endpoints?: EndpointScopeSummary[];
}

/** Linha com chave: ferramenta, endpoint ou skill. */
export interface AccessItem {
  id: string;
  name: string;
  /** Nome para leitor de tela quando o nome sozinho se repete. */
  label?: string;
  description?: string;
  /** API do endpoint ou pacote da skill. */
  group?: string;
  method?: HttpMethod;
  mono?: boolean;
  /** Aviso curto: o que a ferramenta faz com os dados ou por que o endpoint ainda não responde. */
  note?: string;
  readOnly?: boolean;
}

/** Tudo que uma conexão libera. */
export interface GrantAccess {
  scope: GrantScopeMap;
  skillIds: string[];
  allowAdminTools: boolean;
}

export interface Words { one: string; many: string; allowed: string; blocked: string; next: string }
export const TOOL_WORDS: Words = { one: 'ferramenta', many: 'ferramentas', allowed: 'liberadas', blocked: 'bloqueadas', next: 'novas' };
export const ENDPOINT_WORDS: Words = { one: 'endpoint', many: 'endpoints', allowed: 'liberados', blocked: 'bloqueados', next: 'novos' };
export const SKILL_WORDS: Words = { one: 'Skill', many: 'Skills', allowed: 'liberadas', blocked: 'bloqueadas', next: 'novas' };

export const OPEN_ENTRY: GrantScopeEntry = { allowedTools: null, allowedEndpoints: null };

export const usesEndpoints = (item: PickerItem) => item.transport === 'builtin' || Boolean(item.endpoints?.length);
export const wordsOf = (item: PickerItem) => (usesEndpoints(item) ? ENDPOINT_WORDS : TOOL_WORDS);

const RISK_NOTE = { read: undefined, write: 'Altera dados', delete: 'Exclui' } as const;

export function accessItems(item: PickerItem): AccessItem[] {
  if (usesEndpoints(item)) {
    return (item.endpoints ?? []).map((endpoint) => ({
      id: endpoint.id,
      name: endpoint.name,
      description: endpoint.url,
      group: endpoint.service?.name ?? 'Sem API',
      method: endpoint.method,
      note: endpoint.enabled ? undefined : 'Rascunho',
    }));
  }
  return (item.tools ?? []).map((tool) => {
    const risk = toolRisk(tool.name, tool.readOnly);
    return { id: tool.name, name: tool.name, description: tool.description, mono: true, note: RISK_NOTE[risk], readOnly: risk === 'read' };
  });
}

/** `null` libera tudo, inclusive o que surgir; sem entrada, nada. */
export function allowedList(item: PickerItem, entry: GrantScopeEntry | undefined): string[] | null {
  if (!entry) return [];
  return usesEndpoints(item) ? entry.allowedEndpoints : entry.allowedTools;
}

/** Troca o que um conector libera. Lista vazia desliga o conector, para o agente não ver um conector sem nada dentro. */
export function withAllowed(scope: GrantScopeMap, item: PickerItem, ids: string[] | null): GrantScopeMap {
  if (ids?.length === 0) return withoutConnector(scope, item.id);
  const entry = scope[item.id] ?? OPEN_ENTRY;
  return { ...scope, [item.id]: usesEndpoints(item) ? { ...entry, allowedEndpoints: ids } : { ...entry, allowedTools: ids } };
}

export function withoutConnector(scope: GrantScopeMap, id: string): GrantScopeMap {
  const { [id]: _removed, ...rest } = scope;
  return rest;
}

export function connectorAccess(item: PickerItem, entry: GrantScopeEntry | undefined) {
  const list = allowedList(item, entry);
  const known = usesEndpoints(item) ? (item.endpoints ?? []).map((e) => e.id) : (item.tools ?? []).map((t) => t.name);
  if (list === null) return { on: known.length, total: known.length, state: true as const };
  const allowed = new Set(list);
  const on = known.reduce((sum, id) => sum + Number(allowed.has(id)), 0);
  const state = !list.length ? false : on > 0 && on === known.length ? true : ('mixed' as const);
  return { on, total: known.length, state };
}

export function accessOf(grant: Grant): GrantAccess {
  return {
    scope: Object.fromEntries(grant.installations.map((i) => [i.id, { allowedTools: i.allowedTools ?? null, allowedEndpoints: i.allowedEndpoints ?? null }])),
    skillIds: grant.skillIds,
    allowAdminTools: Boolean(grant.allowAdminTools),
  };
}

/** Mostra o novo acesso na lista antes da resposta do servidor. */
export function withAccess(grant: Grant, access: GrantAccess, installations: InstallationSummary[]): Grant {
  const known = new Map(grant.installations.map((i) => [i.id, i]));
  const summaries = new Map(installations.map((i) => [i.id, i]));
  return {
    ...grant,
    skillIds: access.skillIds,
    allowAdminTools: access.allowAdminTools,
    installations: Object.entries(access.scope).flatMap(([id, entry]) => {
      const base = known.get(id) ?? summaries.get(id);
      return base ? [{ id, slug: base.slug, name: base.name, transport: base.transport, status: base.status, toolCount: base.toolCount, ...entry }] : [];
    }),
  };
}

/** Endpoints apagados continuam na lista guardada, e o servidor recusa a gravação inteira por causa deles. */
export function scopePayload(scope: GrantScopeMap, installations: InstallationSummary[]) {
  const endpoints = new Set(installations.flatMap((i) => (i.endpoints ?? []).map((e) => e.id)));
  return Object.entries(scope).map(([installationId, entry]) => ({
    installationId,
    allowedTools: entry.allowedTools,
    allowedEndpoints: entry.allowedEndpoints?.filter((id) => endpoints.has(id)) ?? null,
  }));
}

export const plural = (count: number, one: string, many: string) => `${count.toLocaleString('pt-BR')} ${count === 1 ? one : many}`;
