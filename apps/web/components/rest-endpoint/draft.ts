import { serializeEditableHooks, toEditableHooks, type EditableHookStep } from '@/components/rest-endpoint/hook-steps';
import type { HttpMethod, RestEndpointDetail, RestResponsePolicy, UrlParamMapping } from '@/lib/types';

export const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

/** Altura dos campos: 32 px no computador e 40 px onde se toca. */
export const FIELD = 'max-lg:h-10';
export const SELECT = 'h-8 w-full max-lg:h-10';

export interface HeaderRow {
  name: string;
  value: string;
  secret: boolean;
  valueSet?: boolean;
  /** Referência a segredo ou variável, como "Bearer {{secrets.TOKEN}}". Exclui o valor fixo. */
  template?: string;
}

/** Valor de query que vai sempre e que o agente não vê. */
export interface FixedQueryRow {
  name: string;
  value: string;
}

export const EMPTY_PARAM: UrlParamMapping = { name: '', in: 'query', sourceKey: '', type: 'string', description: '', required: false, defaultValue: '' };

/** Tudo o que a pessoa edita, no formato dos campos da tela. */
export interface EndpointDraft {
  name: string;
  slug: string;
  serviceId: string;
  useServiceAuth: boolean;
  description: string;
  method: HttpMethod;
  url: string;
  timeoutSeconds: string;
  enabled: boolean;
  responsePolicy: RestResponsePolicy;
  urlParams: UrlParamMapping[];
  fixedQuery: FixedQueryRow[];
  headers: HeaderRow[];
  preHooks: EditableHookStep[];
  postHooks: EditableHookStep[];
  inputSchema: string;
  outputSchema: string;
}

export type PatchDraft = (patch: Partial<EndpointDraft>) => void;

const asJson = (schema: Record<string, unknown> | null | undefined) => (schema ? JSON.stringify(schema, null, 2) : '');

export function draftFrom(endpoint: RestEndpointDetail | undefined, serviceId: string | null | undefined): EndpointDraft {
  const params = endpoint?.urlParams ?? [];
  return {
    name: endpoint?.name ?? '',
    slug: endpoint?.slug ?? '',
    serviceId: endpoint?.serviceId ?? serviceId ?? '',
    useServiceAuth: endpoint?.useServiceAuth ?? true,
    description: endpoint?.description ?? '',
    method: endpoint?.method ?? 'GET',
    url: endpoint?.url ?? '',
    timeoutSeconds: String((endpoint?.timeoutMs ?? 30_000) / 1000),
    enabled: endpoint?.enabled ?? true,
    responsePolicy: endpoint?.responsePolicy ?? 'redacted_body',
    urlParams: params.filter((param) => !param.hidden),
    fixedQuery: params.filter((param) => param.hidden).map((param) => ({ name: param.name, value: param.defaultValue })),
    headers: (endpoint?.headers ?? []).map(({ name, value, secret, valueSet, template }) => ({ name, value: value ?? '', secret, valueSet, template: template || undefined })),
    preHooks: toEditableHooks(endpoint?.hooks?.pre),
    postHooks: toEditableHooks(endpoint?.hooks?.post),
    inputSchema: asJson(endpoint?.inputSchema),
    outputSchema: asJson(endpoint?.outputSchema),
  };
}

/**
 * Mudança de endereço. Em endpoint salvo, sair do endereço conferido liga a sanitização de novo;
 * quem confia no destino novo desliga em seguida, e continuar digitando não desfaz essa escolha.
 */
export function urlChange(draft: EndpointDraft, url: string, savedUrl?: string): Partial<EndpointDraft> {
  return draft.url === savedUrl && url !== savedUrl ? { url, responsePolicy: 'metadata_only' } : { url };
}

/** Nomes entre chaves no caminho da URL, sem repetir. */
export function placeholdersOf(url: string) {
  const path = url.split(/[?#]/)[0].replace(/^[a-z]+:\/\/[^/]*/i, '');
  return [...new Set([...path.matchAll(/\{([A-Za-z0-9_.-]+)\}/g)].map((match) => match[1]))];
}

/** Mensagem do que impede o texto de ser um formato válido, ou nulo quando está certo ou vazio. */
export function schemaProblem(text: string) {
  if (!text.trim()) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? null : 'O formato precisa ser um objeto JSON, entre chaves.';
  } catch {
    return 'O JSON tem um erro. Confira vírgulas e aspas.';
  }
}

/** Deduz o JSON Schema a partir de um exemplo. */
export function schemaFromSample(sample: unknown): Record<string, unknown> {
  if (sample === null) return { type: 'null' };
  if (Array.isArray(sample)) return { type: 'array', items: sample.length ? schemaFromSample(sample[0]) : {} };
  if (typeof sample === 'number') return { type: Number.isInteger(sample) ? 'integer' : 'number' };
  if (typeof sample !== 'object') return { type: typeof sample };
  const entries = Object.entries(sample);
  const required = entries.filter(([, value]) => value !== null && value !== undefined).map(([key]) => key);
  return { type: 'object', properties: Object.fromEntries(entries.map(([key, value]) => [key, schemaFromSample(value)])), ...(required.length ? { required } : {}) };
}

const MAX_SECONDS = 60;

/** Corpo de POST e PATCH em /rest-endpoints. Lança com a mensagem pronta quando uma etapa auxiliar tem JSON inválido. */
export function payloadFrom({ timeoutSeconds, fixedQuery, headers, urlParams, preHooks, postHooks, inputSchema, outputSchema, serviceId, ...rest }: EndpointDraft) {
  const seconds = Number(timeoutSeconds.replace(',', '.')) || 30;
  return {
    ...rest,
    serviceId: serviceId || null,
    timeoutMs: Math.round(Math.min(Math.max(seconds, 1), MAX_SECONDS) * 1000),
    urlParams: [
      ...urlParams.filter((param) => param.name.trim()).map((param) => ({ ...param, name: param.name.trim(), sourceKey: param.sourceKey.trim(), description: param.description.trim() })),
      ...fixedQuery.filter((row) => row.name.trim()).map((row) => ({ ...EMPTY_PARAM, name: row.name.trim(), defaultValue: row.value, hidden: true })),
    ],
    headers: headers.filter((header) => header.name.trim()).map(({ name, value, secret, template }) => ({
      name: name.trim(), value: template ? '' : value, secret: template ? true : secret, template: template || null,
    })),
    inputSchema: inputSchema.trim() ? JSON.parse(inputSchema) : null,
    outputSchema: outputSchema.trim() ? JSON.parse(outputSchema) : null,
    hooks: { pre: serializeEditableHooks(preHooks), post: serializeEditableHooks(postHooks) },
  };
}

export const replaceAt = <T,>(list: T[], index: number, patch: Partial<T>) => list.map((item, at) => (at === index ? { ...item, ...patch } : item));
export const removeAt = <T,>(list: T[], index: number) => list.filter((_, at) => at !== index);
