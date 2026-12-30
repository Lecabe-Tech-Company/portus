import type { StatusTone } from '@/components/ui/badge';
import { endpointCategory } from '@/lib/categorize';
import type { HttpMethod, RestApiDefinitionSummary, RestEndpointSummary, RestServiceSummary } from '@/lib/types';
import { awningColor } from './awning';

/** Fachada da rua: um endereço com credenciais próprias. `service` é nulo nos endpoints sem API. */
export interface ApiInstance {
  id: string;
  label: string;
  color: string;
  service: RestServiceSummary | null;
  endpoints: RestEndpointSummary[];
}

/** Uma API da empresa: modelo importado com várias instâncias, API criada à mão ou endpoints avulsos. */
export interface ApiGroup {
  key: string;
  kind: 'definition' | 'service' | 'loose';
  name: string;
  description: string;
  docsUrl: string | null;
  sourceFormat: string | null;
  /** Só em `definition`: id do modelo importado. */
  definitionId: string | null;
  href: string;
  instances: ApiInstance[];
}

export interface Operation {
  name: string;
  method: HttpMethod;
  path: string;
}

/** Linha da rua: a mesma operação em cada instância. */
export interface StreetRow extends Operation {
  key: string;
  category: string;
  cells: Map<string, RestEndpointSummary>;
}

export const LOOSE_ID = 'none';

export const SOURCE_LABEL: Record<string, string> = {
  openapi3: 'Importada de OpenAPI 3',
  swagger2: 'Importada de Swagger 2',
  scribe: 'Importada de Scribe',
  postman: 'Importada do Postman',
  docs: 'Importada da documentação',
  'official-rest': 'Modelo do Plugway',
};

export const plural = (count: number, one: string, many: string) => `${count.toLocaleString('pt-BR')} ${count === 1 ? one : many}`;

export const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** "Omie, Loja Centro" vira "Loja Centro" quando a API já se chama Omie. */
export function instanceLabel(name: string, apiName: string) {
  if (!fold(name).startsWith(fold(apiName))) return name;
  return name.slice(apiName.length).replace(/^[\s,.:·|/()–—-]+/, '').replace(/\)$/, '') || name;
}

/** Caminho sem a parte que é da instância, para a mesma operação casar entre endereços diferentes. */
export function relativePath(url: string, baseUrl?: string | null) {
  const base = baseUrl?.replace(/\/+$/, '');
  if (base && url.startsWith(base)) return url.slice(base.length) || '/';
  return url.replace(/^https?:\/\/[^/]+/, '') || '/';
}

export const shortUrl = (url: string) => url.replace(/^https?:\/\//, '');

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/** Monta as APIs a partir das listas do servidor. Custo linear no total de itens. */
export function groupApis(definitions: RestApiDefinitionSummary[], services: RestServiceSummary[], endpoints: RestEndpointSummary[]): ApiGroup[] {
  const byService = groupBy(endpoints, (endpoint) => endpoint.serviceId ?? LOOSE_ID);
  const byDefinition = groupBy(services, (service) => service.definitionId ?? '');
  const groups: ApiGroup[] = definitions.map((definition) => ({
    key: definition.id,
    kind: 'definition',
    name: definition.name,
    description: definition.description,
    docsUrl: definition.docsUrl,
    sourceFormat: definition.sourceFormat,
    definitionId: definition.id,
    href: `/endpoints/definitions/${definition.id}`,
    instances: (byDefinition.get(definition.id) ?? []).map((service, index) => ({
      id: service.id,
      label: instanceLabel(service.name, definition.name),
      color: awningColor(index),
      service,
      endpoints: byService.get(service.id) ?? [],
    })),
  }));
  for (const service of byDefinition.get('') ?? []) {
    groups.push({
      key: service.id,
      kind: 'service',
      name: service.name,
      description: service.description,
      docsUrl: service.docsUrl,
      sourceFormat: service.sourceFormat,
      definitionId: null,
      href: `/endpoints?api=${service.id}`,
      instances: [{ id: service.id, label: 'Instância única', color: awningColor(0), service, endpoints: byService.get(service.id) ?? [] }],
    });
  }
  groups.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  const loose = byService.get(LOOSE_ID);
  if (loose) {
    groups.push({
      key: LOOSE_ID, kind: 'loose', name: 'Endpoints avulsos', description: 'Criados sem uma API.', docsUrl: null, sourceFormat: null, definitionId: null,
      href: `/endpoints?api=${LOOSE_ID}`,
      instances: [{ id: LOOSE_ID, label: 'Sem API', color: awningColor(4), service: null, endpoints: loose }],
    });
  }
  return groups;
}

/**
 * Junta a mesma operação de cada instância em uma linha. Casa por método e caminho; o nome só entra
 * quando uma instância repete o par (APIs como a do Omie usam um caminho para várias operações).
 * Custo linear no total de endpoints.
 */
export function buildRows(group: ApiGroup, operations: Operation[] = []): StreetRow[] {
  if (!group.instances.length) {
    return operations.map((operation, index) => ({ ...operation, key: `modelo-${index}`, category: endpointCategory(operation.path), cells: new Map() }));
  }
  const entries = group.instances.flatMap((instance) => instance.endpoints.map((endpoint) => {
    const path = relativePath(endpoint.url, instance.service?.baseUrl);
    return { instance, endpoint, path, pair: `${endpoint.method} ${path}` };
  }));
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const { instance, pair } of entries) {
    const mark = `${instance.id} ${pair}`;
    if (seen.has(mark)) repeated.add(pair);
    seen.add(mark);
  }
  const rows = new Map<string, StreetRow>();
  for (const { instance, endpoint, path, pair } of entries) {
    let key = repeated.has(pair) ? `${pair} ${endpoint.name}` : pair;
    // Mesmo método, caminho e nome na mesma instância: cada cópia ganha a própria linha.
    if (rows.get(key)?.cells.has(instance.id)) key = endpoint.id;
    let row = rows.get(key);
    if (!row) {
      row = { key, name: endpoint.name, method: endpoint.method, path, category: endpointCategory(path), cells: new Map() };
      rows.set(key, row);
    }
    row.cells.set(instance.id, endpoint);
  }
  return [...rows.values()];
}

/** `term` já vem de `fold`. */
export const endpointMatches = (endpoint: RestEndpointSummary, term: string) =>
  fold(`${endpoint.name} ${endpoint.slug} ${endpoint.url} ${endpoint.description}`).includes(term);

/** Estado da autenticação em poucas palavras, sem prometer mais do que o servidor informa. */
export function authState(service: RestServiceSummary | null): { tone: StatusTone; label: string } | null {
  if (!service) return null;
  const auth = service.auth;
  // A lista não diz se há chaves nos cabeçalhos da instância, então aqui só se fala do token.
  if (!auth || auth.type === 'none') return { tone: 'neutral', label: service.definitionId ? 'Sem token' : 'Sem autenticação' };
  if (auth.status === 'active') return { tone: 'positive', label: 'Autenticada' };
  if (auth.status === 'expired') return { tone: 'warning', label: 'Token vencido' };
  if (auth.status === 'needs_auth') return { tone: 'warning', label: 'Falta autorizar' };
  if (auth.status === 'error') return { tone: 'destructive', label: 'Erro no token' };
  return { tone: 'neutral', label: 'Token não testado' };
}

const READ_VERB = /^(listar?|consultar?|buscar?|obter|ver|ler|pesquisar?|exportar?|baixar|contar|list|get|search|find|fetch|read|query|retrieve|lookup|count|export|download|show)\b/;

/** Consulta ou alteração. O método decide, e o nome corrige APIs que consultam por POST. */
export const isReadOperation = ({ method, name }: Pick<Operation, 'method' | 'name'>) => method === 'GET' || (method === 'POST' && READ_VERB.test(fold(name)));
