import { performance } from 'node:perf_hooks';
import { abortable, assertJsonDepth, containsSensitive, inputLimit, publicRestError, RestExecutionError, sensitiveVariants } from './rest-safety';
export { NEW_ENDPOINT_RESPONSE_POLICY, publicRestError, REST_RESPONSE_POLICIES, RestExecutionError } from './rest-safety';
import { findEmbeddedFiles, isFileType, LargeResponseGate, MAX_FILE_RESPONSE_BYTES, mediaType, type ResponseFileStore } from './response-files';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { decryptJson, encryptJson } from './crypto';
import { prisma, type HttpMethod, type RestEndpoint } from './db';
import { assertPublicUrl, parsePublicUrl, NetworkPolicyError } from './net';
import { pinnedHttpRequest, assertRedirectOrigin, isSensitiveHeader } from './pinned-http';
import { valueRefSchema, hiddenValuePartsSchema, headerTemplate, hasReferenceSyntax, publicMappings, assertProtectedInputs, prepareRestReferences, RestReferenceError, type HeaderPart } from './rest-references';
import { extractJsonPath, resolveServiceAuthHeader, RestServiceAuthError, type ResolvedServiceAuth } from './rest-service-auth';
import { isOmieCredentialField, OMIE_CREDENTIAL_FIELDS, omieReadOperation } from './omie-rest';
import type { InstallationConfig } from './templates';
import type { CachedTool, LoadedInstallation } from './upstream';

export const PLUGWAY_REST_SLUG = 'plugway-rest';
export const PLUGWAY_REST_NAME = 'Plugway REST';
export const PLUGWAY_REST_DESCRIPTION =
  'Executa endpoints REST configurados no Plugway pelo slug, com mapeamento de parâmetros de URL (path e query), validação de schema de input/output e cabeçalhos pré-configurados ou enriquecidos na chamada MCP.';

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export const httpMethodSchema = z.enum(HTTP_METHODS);

export const urlParamMappingSchema = z.object({
  /** Nome do parâmetro na URL: placeholder {name} no path ou chave na query string. */
  name: z
    .string()
    .trim()
    .min(1, 'Informe o nome do parâmetro')
    .max(100)
    .regex(/^[A-Za-z0-9_.\-\[\]]+$/, 'Nome de parâmetro inválido'),
  /** Onde o parâmetro entra na URL. */
  in: z.enum(['path', 'query']),
  /** Nome da chave recebida na chamada MCP, se diferente de `name` (ex.: MCP envia "pagina" -> query "page"). */
  sourceKey: z
    .string()
    .trim()
    .max(100)
    .regex(/^[A-Za-z0-9_.\-]*$/, 'Chave MCP inválida')
    .optional()
    .default(''),
  type: z.enum(['string', 'number', 'integer', 'boolean']).default('string'),
  /** Quando true (apenas query), aceita array de valores na chamada MCP e repete a chave na query string (ex.: ?id[]=1&id[]=2). */
  multiple: z.boolean().optional().default(false),
  description: z.string().trim().max(500).optional().default(''),
  required: z.boolean().default(false),
  defaultValue: z.string().max(1000).optional().default(''),
  variableName: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/).optional(),
  variableRef: valueRefSchema.optional(),
  /**
   * Query padrão oculta (apenas `in: 'query'`): sempre enviada com o valor configurado pelo dono do endpoint.
   * O agente não a vê na descoberta e não consegue informá-la nem sobrescrevê-la. O valor pode ser literal
   * (`defaultValue`) ou um template com Variables e Secrets do Plugway (`{{variables.NOME}}`, `{{secrets.NOME}}`),
   * compilado em `valueParts`.
   */
  hidden: z.boolean().optional(),
  valueParts: hiddenValuePartsSchema.optional(),
});
export type UrlParamMapping = z.infer<typeof urlParamMappingSchema>;
export const urlParamsSchema = z.array(urlParamMappingSchema).max(50);
export const adminUrlParamsSchema = z.array(urlParamMappingSchema.omit({variableRef:true,valueParts:true}).strict()).max(50);

/**
 * Deduplica parâmetros de query repetidos (ex.: `id[]=1&id[]=2`), marcando-os como `multiple: true`
 * e sugerindo um `sourceKey` limpo sem colchetes (ex.: `id`) para a camada MCP quando não houver conflito.
 */
export function normalizeUrlParams(rawParams: UrlParamMapping[]): UrlParamMapping[] {
  const result: UrlParamMapping[] = [];
  const byKey = new Map<string, UrlParamMapping>();

  for (const raw of rawParams) {
    const name = raw.name.trim();
    if (!name) continue;
    if (raw.hidden) {
      result.push({ ...raw, name, in: 'query', sourceKey: '', type: 'string', multiple: false, required: false });
      continue;
    }
    const key = `${raw.in}:${name}`;
    const existing = byKey.get(key);
    const endsWithBrackets = raw.in === 'query' && name.endsWith('[]');

    if (existing) {
      if (raw.in === 'query') {
        existing.multiple = true;
        if (!existing.description && raw.description) existing.description = raw.description;
        if (!existing.sourceKey && raw.sourceKey) existing.sourceKey = raw.sourceKey;
        if (raw.required) existing.required = true;
      }
      continue;
    }

    const entry: UrlParamMapping = {
      ...raw,
      name,
      multiple: raw.in === 'query' ? Boolean(raw.multiple || endsWithBrackets) : false,
    };
    byKey.set(key, entry);
    result.push(entry);
  }

  // Sugere sourceKey limpo sem `[]` para parâmetros query múltiplos (ex.: `id[]` -> `id`) na camada MCP
  const usedKeys = new Set<string>();
  for (const p of result) {
    if (p.hidden) continue;
    usedKeys.add(p.name.toLowerCase());
    if (p.sourceKey?.trim()) usedKeys.add(p.sourceKey.trim().toLowerCase());
  }
  for (const p of result) {
    if (!p.hidden && p.in === 'query' && p.multiple && !p.sourceKey?.trim() && p.name.endsWith('[]')) {
      const clean = p.name.slice(0, -2);
      if (clean && /^[A-Za-z0-9_.\-]+$/.test(clean) && !usedKeys.has(clean.toLowerCase())) {
        p.sourceKey = clean;
        usedKeys.add(clean.toLowerCase());
      }
    }
  }

  return result;
}

/** Chaves (minúsculas) que um parâmetro de query oculto reserva: o nome e a variante com `[]`. */
function hiddenQueryKeys(name: string): string[] {
  const lower = name.trim().toLowerCase();
  const base = lower.endsWith('[]') ? lower.slice(0, -2) : lower;
  return [base, `${base}[]`];
}

/**
 * Valida as queries padrão ocultas de um endpoint. Retorna a mensagem de erro, ou `null` se estiver tudo certo.
 * Uma query oculta não pode repetir outra nem colidir com um parâmetro que o agente informa.
 */
export function hiddenQueryParamsError(params: UrlParamMapping[]): string | null {
  const hidden = params.filter((p) => p.hidden);
  if (!hidden.length) return null;
  const agentKeys = new Set<string>();
  for (const p of params) {
    if (p.hidden) continue;
    for (const k of [p.name, p.sourceKey]) if (k?.trim()) agentKeys.add(k.trim().toLowerCase());
  }
  const seen = new Set<string>();
  for (const p of hidden) {
    if (p.in !== 'query') return `Query padrão "${p.name}" deve ser de query string.`;
    if (p.variableName !== undefined || p.variableRef !== undefined) {
      return `Query padrão "${p.name}": use {{variables.NOME}} no valor em vez de Variable protegida.`;
    }
    const keys = hiddenQueryKeys(p.name);
    if (keys.some((k) => seen.has(k))) return `Query padrão "${p.name}" duplicada.`;
    if (keys.some((k) => agentKeys.has(k))) {
      return `Query padrão "${p.name}" conflita com um parâmetro informado pelo agente.`;
    }
    keys.forEach((k) => seen.add(k));
  }
  return null;
}

export const restHeaderInputSchema = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{1,100}$/, 'Nome de cabeçalho inválido'),
  value: z.string().max(8192).optional().default(''),
  secret: z.boolean().default(true),
  template: z.string().min(1).max(8192).nullable().optional(),
}).strict();

export interface RestHeaderSecret {
  name: string;
  value: string;
  /** Se true, fica mascarado na UI e protegido contra sobrescrita pelo agente na chamada MCP. */
  secret: boolean;
  parts?: HeaderPart[];
}

export interface RestHeadersPayload {
  headers: RestHeaderSecret[];
}

export interface MaskedRestHeader {
  name: string;
  value: string | null;
  secret: boolean;
  valueSet: boolean;
  template?: string;
}

export interface RestCallInput {
  params?: Record<string, unknown>;
  pathParams?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: unknown;
  headers?: Record<string, string>;
}

export const endpointHookExtractSchema = z.object({
  /** Caminho JSON na resposta da pré-chamada (ex.: access_token, data.session.id). */
  fromPath: z.string().trim().min(1).max(200),
  /** Onde injetar o valor extraído na chamada principal. */
  target: z.enum(['header', 'query', 'path', 'body']),
  /** Nome do cabeçalho, parâmetro ou campo no corpo da chamada principal. */
  targetName: z.string().trim().min(1).max(120),
  /** Prefixo opcional (ex.: "Bearer " para Authorization). */
  prefix: z.string().max(64).optional().default(''),
  /** Se true, trata o valor extraído como sensível (nunca vaza na resposta/logs). */
  secret: z.boolean().optional().default(true),
});
export type EndpointHookExtract = z.infer<typeof endpointHookExtractSchema>;

export const endpointHookStepSchema = z.object({
  id: z.string().trim().min(1).max(64),
  endpointId: z.string().uuid(),
  label: z.string().trim().max(120).optional().default(''),
  onError: z.enum(['abort', 'continue']).default('abort'),
  /** Parâmetros (path/query) enviados à chamada auxiliar. Aceita valores fixos ou {{input.chave}}. */
  params: z.record(z.string().max(1000)).optional().default({}),
  /** Corpo JSON opcional enviado à chamada auxiliar (POST/PUT/PATCH). */
  body: z.unknown().optional(),
  /** Valores extraídos da resposta da pré-chamada e injetados na chamada principal. */
  extract: z.array(endpointHookExtractSchema).max(10).optional().default([]),
});
export type EndpointHookStep = z.infer<typeof endpointHookStepSchema>;

export const endpointHooksSchema = z.object({
  pre: z.array(endpointHookStepSchema).max(5).default([]),
  post: z.array(endpointHookStepSchema).max(5).default([]),
});
export type EndpointHooksConfig = z.infer<typeof endpointHooksSchema>;

export function parseEndpointHooks(raw: unknown): EndpointHooksConfig {
  const parsed = endpointHooksSchema.safeParse(raw);
  return parsed.success ? parsed.data : { pre: [], post: [] };
}

export interface EndpointExecutionTraceStep {
  phase: 'service_auth' | 'pre' | 'main' | 'post';
  label: string;
  endpointId?: string;
  method?: HttpMethod;
  status: 'ok' | 'skipped' | 'error';
  httpStatus?: number;
  durationMs?: number;
  detail?: string;
}

export interface RestCallResult {
  endpoint: string;
  method: HttpMethod;
  url: string;
  status: number;
  ok: boolean;
  durationMs: number;
  contentType: string | null;
  body: unknown;
  code?: string;
  redacted?: boolean;
  truncated?: boolean;
  outcomeUnknown?: boolean;
  trace?: EndpointExecutionTraceStep[];
  /**
   * Somente em execuções de teste pelo dono (options.includeRawBody): corpo integral devolvido pela API,
   * independente de status/política, com os valores de credenciais conhecidos mascarados.
   * Nunca é preenchido no caminho do agente (MCP).
   */
  raw?: {
    status: number;
    contentType: string | null;
    headers: Record<string, string>;
    body: unknown;
    truncated: boolean;
    bytes: number;
  };
}

export class RestValidationError extends Error {
  constructor(
    message: string,
    readonly details: string[] = [],
  ) {
    super(message);
  }
}

/** Teto do que entra na conversa do agente. Arquivos vão por link, até MAX_FILE_RESPONSE_BYTES. */
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const largeResponses = new LargeResponseGate(3);
const MAX_REQUEST_BYTES = 1024 * 1024;
const MAX_REDIRECTS = 5;
const MAX_TIMEOUT_MS = 60_000;
const BLOCKED_HEADERS = new Set([
  'host',
  'content-length',
  'connection',
  'transfer-encoding',
  'keep-alive',
  'upgrade',
  'te',
  'trailer',
  'proxy-connection',
  'proxy-authorization',
  'proxy-authenticate',
]);
const HEADER_NAME_RE = /^[A-Za-z0-9-]{1,100}$/;
const PLACEHOLDER_RE = /\{([A-Za-z0-9_.\-]+)\}/g;

// ------------------------------------------------------------------ Template oficial nativo

/** Garante que o template oficial Plugway REST exista e esteja aprovado no catálogo. */
export async function ensureBuiltinTemplates() {
  const existing = await prisma.template.findFirst({
    where: { transport: 'builtin', slug: PLUGWAY_REST_SLUG },
  });
  if (existing) {
    if (existing.status !== 'approved' || existing.visibility !== 'public') {
      await prisma.template.update({
        where: { id: existing.id },
        data: { status: 'approved', visibility: 'public' },
      });
    }
    return existing;
  }
  return prisma.template.create({
    data: {
      authorId: null,
      name: PLUGWAY_REST_NAME,
      slug: PLUGWAY_REST_SLUG,
      description: PLUGWAY_REST_DESCRIPTION,
      transport: 'builtin',
      runtime: null,
      command: null,
      args: [],
      packageRef: null,
      url: null,
      configSchema: [],
      upstreamAuth: 'none',
      visibility: 'public',
      status: 'approved',
      reviewedAt: new Date(),
    },
  });
}

// ------------------------------------------------------------------ Criptografia de headers

export function encryptEndpointHeaders(headers: RestHeaderSecret[]): string {
  return encryptJson({ headers } satisfies RestHeadersPayload);
}

export function decryptEndpointHeaders(encrypted: string): RestHeaderSecret[] {
  const parsed = decryptJson<RestHeadersPayload>(encrypted, { headers: [] });
  return Array.isArray(parsed.headers) ? parsed.headers : [];
}

/** Cabeçalhos do endpoint com os da instância por cima, comparando nomes sem diferenciar maiúsculas. */
export function applyInstanceHeaders(headers: RestHeaderSecret[], instanceHeaders: RestHeaderSecret[]): RestHeaderSecret[] {
  const names = new Set(instanceHeaders.map(h => h.name.toLowerCase()));
  return [...headers.filter(h => !names.has(h.name.toLowerCase())), ...instanceHeaders];
}

/** Lojas podem dividir a mesma origem; por isso o caminho da URL base também delimita a instância. */
export function isInstanceDestination(baseUrl: string | null, url: URL): boolean {
  if (!baseUrl) return false;
  const base = new URL(baseUrl);
  const path = base.pathname.replace(/\/+$/, '');
  return base.origin === url.origin && (url.pathname === path || url.pathname.startsWith(path + '/'));
}

export function maskEndpointHeaders(headers: RestHeaderSecret[]): MaskedRestHeader[] {
  return headers.map((h) => ({
    name: h.name,
    value: h.secret || isSensitiveHeader(h.name) || hasReferenceSyntax(h.value) ? null : h.value,
    secret: h.secret || isSensitiveHeader(h.name) || hasReferenceSyntax(h.value),
    valueSet: Boolean(h.value || h.parts),
    ...(h.parts ? { template: headerTemplate(h.parts) } : {}),
  }));
}

// ------------------------------------------------------------------ Placeholders & validação de URL

/** Extrai placeholders `{nome}` do pathname de uma URL. */
export function extractPathPlaceholders(rawUrl: string): string[] {
  const withoutQuery = rawUrl.split(/[?#]/)[0];
  const schemeIdx = withoutQuery.indexOf('://');
  const pathStart = schemeIdx >= 0 ? withoutQuery.indexOf('/', schemeIdx + 3) : -1;
  if (pathStart < 0) return [];
  const pathPart = withoutQuery.slice(pathStart);
  const found = new Set<string>();
  for (const m of pathPart.matchAll(PLACEHOLDER_RE)) found.add(m[1]);
  return [...found];
}

/** Valida a URL base do endpoint (aceita placeholders `{param}` apenas no path/query, nunca no host). */
export async function assertPublicEndpointUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  const schemeIdx = trimmed.indexOf('://');
  if (schemeIdx < 0) throw new Error('Use http:// ou https://');
  const afterScheme = trimmed.slice(schemeIdx + 3);
  const hostEnd = afterScheme.search(/[/?#]/);
  const authority = hostEnd >= 0 ? afterScheme.slice(0, hostEnd) : afterScheme;
  if (authority.includes('{') || authority.includes('}')) {
    throw new Error('Placeholders {param} não são permitidos no domínio/host da URL');
  }
  const probe = trimmed.replace(PLACEHOLDER_RE, 'param');
  return assertPublicUrl(probe);
}

export function parseUrlParams(raw: unknown): UrlParamMapping[] {
  const res = urlParamsSchema.safeParse(raw ?? []);
  if (!res.success && Array.isArray(raw) && raw.some(m => m && typeof m === 'object' && ('variableRef' in m || 'variableName' in m))) throw new RestReferenceError();
  return res.success ? res.data : [];
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Valida e converte um valor de parâmetro de URL conforme o tipo configurado. */
function coerceParamValue(name: string, raw: unknown, type: UrlParamMapping['type']): string {
  if (type === 'integer') {
    const n = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isInteger(n)) throw new RestValidationError(`Parâmetro "${name}" deve ser um número inteiro.`);
    return String(n);
  }
  if (type === 'number') {
    const n = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(n)) throw new RestValidationError(`Parâmetro "${name}" deve ser um número.`);
    return String(n);
  }
  if (type === 'boolean') {
    if (typeof raw === 'boolean') return raw ? 'true' : 'false';
    const s = String(raw).trim().toLowerCase();
    if (s === 'true' || s === '1') return 'true';
    if (s === 'false' || s === '0') return 'false';
    throw new RestValidationError(`Parâmetro "${name}" deve ser booleano (true ou false).`);
  }
  return String(raw);
}

/**
 * Monta a URL final aplicando os mapeamentos configurados de path e query,
 * garantindo integridade de origem e proteção anti-SSRF.
 */
export async function buildEndpointUrl(
  baseUrl: string,
  mappings: UrlParamMapping[],
  input: Pick<RestCallInput, 'params' | 'pathParams' | 'query'>,
  signal?: AbortSignal,
): Promise<URL> {
  signal?.throwIfAborted();
  const baseCheck = await abortable(assertPublicEndpointUrl(baseUrl), signal);
  const params = isPlainObject(input.params) ? input.params : {};
  const pathParams = isPlainObject(input.pathParams) ? input.pathParams : {};
  const query = isPlainObject(input.query) ? input.query : {};

  const pathMappings = new Map<string, UrlParamMapping>();
  const queryMappings: UrlParamMapping[] = [];
  const hiddenMappings: UrlParamMapping[] = [];
  for (const m of mappings) {
    if (m.hidden) hiddenMappings.push(m);
    else if (m.in === 'path') pathMappings.set(m.name, m);
    else queryMappings.push(m);
  }

  const consumedQueryKeys = new Set<string>();
  const consumedParamKeys = new Set<string>();

  const pickPathValue = (placeholder: string, m?: UrlParamMapping): unknown => {
    if (m?.variableRef) return m.defaultValue;
    const src = m?.sourceKey?.trim();
    if (src && pathParams[src] !== undefined) return pathParams[src];
    if (pathParams[placeholder] !== undefined) return pathParams[placeholder];
    if (src && params[src] !== undefined) {
      consumedParamKeys.add(src);
      return params[src];
    }
    if (params[placeholder] !== undefined) {
      consumedParamKeys.add(placeholder);
      return params[placeholder];
    }
    if (m?.defaultValue !== undefined && m.defaultValue !== '') return m.defaultValue;
    return undefined;
  };

  // 1. Substitui placeholders {nome} na URL
  const missingPath: string[] = [];
  const replaced = baseUrl.trim().replace(PLACEHOLDER_RE, (_full, name: string) => {
    const m = pathMappings.get(name);
    const val = pickPathValue(name, m);
    if (val === undefined || val === null || val === '') {
      missingPath.push(m?.sourceKey ? `${m.sourceKey} (path {${name}})` : `{${name}}`);
      return '';
    }
    return encodeURIComponent(coerceParamValue(name, val, m?.type ?? 'string'));
  });

  if (missingPath.length) {
    throw new RestValidationError(
      `Parâmetro(s) de path obrigatório(s) ausente(s): ${missingPath.join(', ')}.`,
      missingPath.map((p) => `Informe ${p}`),
    );
  }

  const url = new URL(replaced);
  if (url.origin !== baseCheck.origin) {
    throw new RestValidationError('Parâmetros alteraram a origem da URL configurada.');
  }

  // 2. Aplica mapeamentos configurados de query string
  const missingQuery: string[] = [];
  for (const m of queryMappings) {
    const src = m.sourceKey?.trim();
    let val: unknown;
    if (m.variableRef) val = m.defaultValue;
    else if (src && query[src] !== undefined) {
      val = query[src];
      consumedQueryKeys.add(src);
    } else if (query[m.name] !== undefined) {
      val = query[m.name];
      consumedQueryKeys.add(m.name);
    } else if (src && params[src] !== undefined) {
      val = params[src];
      consumedParamKeys.add(src);
    } else if (params[m.name] !== undefined) {
      val = params[m.name];
      consumedParamKeys.add(m.name);
    } else if (m.defaultValue !== undefined && m.defaultValue !== '') {
      val = m.defaultValue;
    }

    if (val === undefined || val === null || (val === '' && !m.variableRef)) {
      if (m.required) {
        missingQuery.push(src ? `${src} (query "${m.name}")` : `"${m.name}"`);
      }
      continue;
    }

    if (Array.isArray(val)) {
      url.searchParams.delete(m.name);
      for (const item of val) {
        if (item !== undefined && item !== null) {
          url.searchParams.append(m.name, coerceParamValue(m.name, item, m.type));
        }
      }
    } else {
      url.searchParams.set(m.name, coerceParamValue(m.name, val, m.type));
    }
  }

  if (missingQuery.length) {
    throw new RestValidationError(
      `Parâmetro(s) de query obrigatório(s) ausente(s): ${missingQuery.join(', ')}.`,
      missingQuery.map((p) => `Informe ${p}`),
    );
  }

  // 3. Parâmetros extras passados em `query` ou `params` não cobertos por mapeamentos explícitos
  for (const [k, v] of Object.entries(query)) {
    if (consumedQueryKeys.has(k) || v === undefined || v === null) continue;
    if (Array.isArray(v)) {
      for (const item of v) if (item !== undefined && item !== null) url.searchParams.append(k, String(item));
    } else {
      url.searchParams.set(k, String(v));
    }
  }
  for (const [k, v] of Object.entries(params)) {
    if (consumedParamKeys.has(k) || consumedQueryKeys.has(k) || v === undefined || v === null) continue;
    if (Array.isArray(v)) {
      for (const item of v) if (item !== undefined && item !== null) url.searchParams.append(k, String(item));
    } else if (!url.searchParams.has(k)) {
      url.searchParams.set(k, String(v));
    }
  }

  // 4. Queries padrão ocultas: o valor configurado sempre vence. Qualquer chave equivalente enviada
  // pelo agente (mesmo nome em qualquer caixa, com ou sem `[]`) é descartada em silêncio.
  if (hiddenMappings.length) {
    const reserved = new Set(hiddenMappings.flatMap((m) => hiddenQueryKeys(m.name)));
    for (const k of [...new Set(url.searchParams.keys())]) {
      if (reserved.has(k.toLowerCase())) url.searchParams.delete(k);
    }
    for (const m of hiddenMappings) url.searchParams.append(m.name, m.defaultValue ?? '');
  }

  if (Buffer.byteLength(url.toString()) > 8192 || [...url.searchParams].length + extractPathPlaceholders(baseUrl).length > 50) inputLimit();
  signal?.throwIfAborted();
  return abortable(assertPublicUrl(url.toString()), signal);
}

// ------------------------------------------------------------------ Mesclagem de cabeçalhos

/**
 * Mescla cabeçalhos padrões do endpoint com cabeçalhos enriquecidos na chamada MCP.
 * Cabeçalhos marcados como `secret: true` nunca podem ser sobrescritos pelo agente.
 */
export function mergeEndpointHeaders(
  defaultHeaders: RestHeaderSecret[],
  extraHeaders?: Record<string, string>,
  hasBody = false,
): Record<string, string> {
  const byLower = new Map<string, { name: string; value: string }>();
  const protectedNames = new Set<string>();

  const configuredNames = new Set<string>();
  const suppliedNames = new Set<string>();
  for (const h of defaultHeaders) {
    const name = h.name.trim();
    if (!name || !HEADER_NAME_RE.test(name)) continue;
    const lower = name.toLowerCase();
    if (configuredNames.has(lower)) throw new RestValidationError('Cabeçalho configurado duplicado');
    configuredNames.add(lower);
    if (BLOCKED_HEADERS.has(lower) || isOmieCredentialField(lower)) continue;
    if (h.value !== '') byLower.set(lower, { name, value: h.value });
    if (h.secret || isSensitiveHeader(name)) protectedNames.add(lower);
  }

  if (extraHeaders && isPlainObject(extraHeaders)) {
    for (const [rawName, rawVal] of Object.entries(extraHeaders)) {
      const name = rawName.trim();
      if (!name || !HEADER_NAME_RE.test(name)) continue;
      const lower = name.toLowerCase();
      if (suppliedNames.has(lower)) throw new RestValidationError('Cabeçalho adicional duplicado');
      suppliedNames.add(lower);
      if (BLOCKED_HEADERS.has(lower) || protectedNames.has(lower) || isOmieCredentialField(lower)) continue;
      if (rawVal === undefined || rawVal === null) continue;
      byLower.set(lower, { name, value: String(rawVal) });
    }
  }

  if (hasBody && !byLower.has('content-type')) {
    byLower.set('content-type', { name: 'Content-Type', value: 'application/json' });
  }
  if (!byLower.has('accept')) {
    byLower.set('accept', { name: 'Accept', value: 'application/json, */*;q=0.8' });
  }

  const out: Record<string, string> = {};
  for (const { name, value } of byLower.values()) out[name] = value;
  return out;
}

// ------------------------------------------------------------------ Validador JSON Schema (inputSchema)

function matchesType(val: unknown, expected: string): boolean {
  switch (expected) {
    case 'null':
      return val === null;
    case 'boolean':
      return typeof val === 'boolean';
    case 'string':
      return typeof val === 'string';
    case 'number':
      return typeof val === 'number' && Number.isFinite(val);
    case 'integer':
      return typeof val === 'number' && Number.isInteger(val);
    case 'array':
      return Array.isArray(val);
    case 'object':
      return isPlainObject(val);
    default:
      return true;
  }
}

/** Valida `data` contra um JSON Schema (Draft 7 / 2020-12 básico). Retorna lista de erros em pt-BR. */
export function validateJsonSchema(schema: unknown, data: unknown, path = '$', depth = 0): string[] {
  if (depth > 20 || !isPlainObject(schema)) return [];
  const errors: string[] = [];

  if (data === null && schema.nullable === true) return [];

  if (schema.const !== undefined && JSON.stringify(data) !== JSON.stringify(schema.const)) {
    errors.push(`${path}: deve ser igual a ${JSON.stringify(schema.const)}`);
    return errors;
  }

  if (Array.isArray(schema.enum)) {
    const ok = schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(data));
    if (!ok) {
      errors.push(`${path}: valor deve ser um de ${schema.enum.map((e) => JSON.stringify(e)).join(', ')}`);
      return errors;
    }
  }

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type.filter((t): t is string => typeof t === 'string') : typeof schema.type === 'string' ? [schema.type] : [];
    if (types.length && !types.some((t) => matchesType(data, t))) {
      errors.push(`${path}: tipo esperado ${types.join(' | ')}`);
      return errors;
    }
  }

  if (typeof data === 'string') {
    if (typeof schema.minLength === 'number' && data.length < schema.minLength) {
      errors.push(`${path}: mínimo de ${schema.minLength} caracteres`);
    }
    if (typeof schema.maxLength === 'number' && data.length > schema.maxLength) {
      errors.push(`${path}: máximo de ${schema.maxLength} caracteres`);
    }
    if (typeof schema.pattern === 'string') {
      try {
        if (!new RegExp(schema.pattern).test(data)) errors.push(`${path}: não corresponde ao padrão "${schema.pattern}"`);
      } catch {
        // padrão regex inválido no schema: ignora
      }
    }
  }

  if (typeof data === 'number') {
    if (typeof schema.minimum === 'number' && data < schema.minimum) errors.push(`${path}: mínimo ${schema.minimum}`);
    if (typeof schema.maximum === 'number' && data > schema.maximum) errors.push(`${path}: máximo ${schema.maximum}`);
    if (typeof schema.exclusiveMinimum === 'number' && data <= schema.exclusiveMinimum) errors.push(`${path}: deve ser maior que ${schema.exclusiveMinimum}`);
    if (typeof schema.exclusiveMaximum === 'number' && data >= schema.exclusiveMaximum) errors.push(`${path}: deve ser menor que ${schema.exclusiveMaximum}`);
  }

  if (Array.isArray(data)) {
    if (typeof schema.minItems === 'number' && data.length < schema.minItems) errors.push(`${path}: mínimo de ${schema.minItems} itens`);
    if (typeof schema.maxItems === 'number' && data.length > schema.maxItems) errors.push(`${path}: máximo de ${schema.maxItems} itens`);
    if (isPlainObject(schema.items)) {
      for (let i = 0; i < data.length && errors.length < 10; i++) {
        errors.push(...validateJsonSchema(schema.items, data[i], `${path}[${i}]`, depth + 1));
      }
    }
  }

  if (isPlainObject(data)) {
    const required = Array.isArray(schema.required) ? schema.required.filter((r): r is string => typeof r === 'string') : [];
    for (const key of required) {
      if (!(key in data) || data[key] === undefined) errors.push(`${path}.${key}: campo obrigatório`);
    }
    const props = isPlainObject(schema.properties) ? schema.properties : null;
    if (props) {
      for (const [k, v] of Object.entries(data)) {
        if (errors.length >= 10) break;
        if (k in props) {
          errors.push(...validateJsonSchema(props[k], v, `${path}.${k}`, depth + 1));
        } else if (schema.additionalProperties === false) {
          errors.push(`${path}.${k}: propriedade adicional não permitida`);
        } else if (isPlainObject(schema.additionalProperties)) {
          errors.push(...validateJsonSchema(schema.additionalProperties, v, `${path}.${k}`, depth + 1));
        }
      }
    }
  }

  if (Array.isArray(schema.anyOf) && schema.anyOf.length) {
    const anyOk = schema.anyOf.some((sub) => validateJsonSchema(sub, data, path, depth + 1).length === 0);
    if (!anyOk) errors.push(`${path}: não corresponde a nenhum dos formatos aceitos (anyOf)`);
  }

  if (Array.isArray(schema.oneOf) && schema.oneOf.length) {
    const matches = schema.oneOf.filter((sub) => validateJsonSchema(sub, data, path, depth + 1).length === 0).length;
    if (matches !== 1) errors.push(`${path}: deve corresponder a exatamente um formato (oneOf)`);
  }

  return errors.slice(0, 10);
}

// ------------------------------------------------------------------ Sanitização da resposta

/**
 * Sanitização configurável pelo outputSchema: em todo objeto cujo schema declara
 * `additionalProperties: false`, só as chaves listadas em `properties` chegam ao agente.
 * Arrays seguem `items`. Sem essa marca o corpo passa inalterado (compatível com endpoints existentes).
 */
export function projectToOutputSchema(data: unknown, schema: unknown, depth = 0): unknown {
  if (depth > 32 || !isPlainObject(schema)) return data;
  const s = schema as { items?: unknown; properties?: unknown; additionalProperties?: unknown };
  if (Array.isArray(data)) {
    return s.items !== undefined && isPlainObject(s.items)
      ? data.map((item) => projectToOutputSchema(item, s.items, depth + 1))
      : data;
  }
  if (!isPlainObject(data)) return data;
  const props = isPlainObject(s.properties) ? (s.properties as Record<string, unknown>) : {};
  const strict = s.additionalProperties === false;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (Object.hasOwn(props, key)) out[key] = projectToOutputSchema(value, props[key], depth + 1);
    else if (!strict) out[key] = value;
  }
  return out;
}

const RAW_HEADER_ALLOW = /^(content-type|content-length|content-language|date|etag|last-modified|cache-control|location|retry-after|x-request-id|x-correlation-id|x-ratelimit-[a-z-]+|ratelimit-[a-z-]+)$/i;

export function maskSensitive(value: string, variants: string[]): string {
  let out = value;
  for (const v of [...variants].sort((a, b) => b.length - a.length)) {
    if (v.length >= 4) out = out.split(v).join('[CREDENCIAL]');
  }
  return out;
}

function buildRawResponse(res: Response, text: string, truncated: boolean, variants: string[]): NonNullable<RestCallResult['raw']> {
  const masked = maskSensitive(text, variants);
  const contentType = res.headers.get('content-type');
  let body: unknown = masked;
  if (!truncated && masked.length > 0 && ((contentType && /json/i.test(contentType)) || /^\s*[\[{]/.test(masked))) {
    try { body = JSON.parse(masked); } catch { body = masked; }
  }
  const headers: Record<string, string> = {};
  res.headers.forEach((value, name) => {
    if (RAW_HEADER_ALLOW.test(name)) headers[name] = maskSensitive(value, variants);
  });
  return {
    status: res.status,
    contentType: contentType ? maskSensitive(contentType, variants) : null,
    headers,
    body,
    truncated,
    bytes: Buffer.byteLength(text),
  };
}

// ------------------------------------------------------------------ Execução HTTP

/** Lê até `limit`. O que passa disso é descartado, e `bytes` traz só o começo, para o modo de teste. */
async function readBoundedBody(res: Response, signal: AbortSignal, limit: number, onLarge?: () => Promise<void>): Promise<{ bytes: Buffer; truncated: boolean }> {
  if (!res.body) return { bytes: Buffer.alloc(0), truncated: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await abortable(reader.read(), signal);
      if (done) break;
      if (!value) continue;
      if (total + value.byteLength > limit) {
        void reader.cancel().catch(() => undefined);
        return { bytes: Buffer.concat(chunks), truncated: true };
      }
      if (total <= MAX_RESPONSE_BYTES && total + value.byteLength > MAX_RESPONSE_BYTES) await onLarge?.();
      chunks.push(value);
      total += value.byteLength;
    }
    signal.throwIfAborted();
    return { bytes: Buffer.concat(chunks), truncated: false };
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

function assertRestInputBounds(endpoint: RestEndpoint, input: RestCallInput, headers: RestHeaderSecret[]) {
  assertJsonDepth(input);
  for (const schema of [endpoint.inputSchema, endpoint.outputSchema]) {
    if (schema) {
      assertJsonDepth(schema);
      if (Buffer.byteLength(JSON.stringify(schema)) > 65536) inputLimit();
    }
  }
  if (Array.isArray(endpoint.urlParams) && endpoint.urlParams.length > 50) inputLimit();
  let supplied = 0;
  for (const values of [input.params, input.pathParams, input.query]) {
    if (values) for (const v of Object.values(values)) supplied += Array.isArray(v) ? v.length : 1;
  }
  if (supplied > 50 || headers.length > 30 || Object.keys(input.headers ?? {}).length > 30) inputLimit();
  for (const value of [...headers.map(h => h.value), ...Object.values(input.headers ?? {})]) {
    if (typeof value !== 'string' || Buffer.byteLength(value) > 8192) inputLimit();
    if (/[\u0000-\u001f\u007f]/.test(value)) throw new RestValidationError('Valor de cabeçalho inválido');
  }
}

function resolveInputTemplate(raw: string, mainInput: RestCallInput): string {
  return raw.replace(/\{\{\s*input\.([A-Za-z0-9_.\-\[\]]+)\s*\}\}/g, (_match, expr: string) => {
    const sources: unknown[] = [mainInput.pathParams, mainInput.query, mainInput.params, mainInput.body];
    for (const src of sources) {
      if (!src || typeof src !== 'object') continue;
      const val = extractJsonPath(src, expr);
      if (val !== undefined && val !== null) return typeof val === 'object' ? JSON.stringify(val) : String(val);
    }
    return '';
  });
}

function resolveHookBody(value: unknown, mainInput: RestCallInput, depth = 0): unknown {
  if (depth > 8) return value;
  if (typeof value === 'string') return resolveInputTemplate(value, mainInput);
  if (Array.isArray(value)) return value.map((item) => resolveHookBody(item, mainInput, depth + 1));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      out[k] = resolveHookBody(v, mainInput, depth + 1);
    }
    return out;
  }
  return value;
}

/** Single deadline across preparation, DNS, all redirects and body; parent cancellation is additive. */
export async function executeRestEndpoint(
  endpoint: RestEndpoint,
  input: RestCallInput,
  parentSignal?: AbortSignal,
  options?: { depth?: number; onRawJson?: (parsed: unknown) => void; includeRawBody?: boolean; fileStore?: ResponseFileStore },
): Promise<RestCallResult> {
  const depth = options?.depth ?? 0;
  const started = performance.now();
  const timeoutMs = Math.min(Math.max(endpoint.timeoutMs || 30_000, 1_000), MAX_TIMEOUT_MS);
  const timer = AbortSignal.timeout(timeoutMs);
  const signal = parentSignal ? AbortSignal.any([timer, parentSignal]) : timer;
  const check = () => {
    if (performance.now() - started >= timeoutMs) throw new RestExecutionError('REST_TIMEOUT', 'Tempo limite da execução REST atingido.');
    signal.throwIfAborted();
  };
  let mutationDispatched = false;
  let releaseLarge: () => void = () => undefined;
  const trace: EndpointExecutionTraceStep[] = [];
  const hooks = depth === 0 ? parseEndpointHooks((endpoint as { hooks?: unknown }).hooks) : { pre: [], post: [] };

  const injectedHeaders: RestHeaderSecret[] = [];
  const injectedPath: Record<string, unknown> = {};
  const injectedQuery: Record<string, unknown> = {};
  const injectedBodyFields: Record<string, unknown> = {};
  const injectedSecrets: string[] = [];

  const runHookList = async (phase: 'pre' | 'post', steps: EndpointHookStep[]) => {
    if (!steps.length) return;
    const ids = [...new Set(steps.map((s) => s.endpointId).filter((id) => id !== endpoint.id))];
    if (!ids.length) return;
    const targets = await prisma.restEndpoint.findMany({
      where: { userId: endpoint.userId, id: { in: ids } },
    });
    const byId = new Map(targets.map((t) => [t.id, t]));
    for (const step of steps) {
      check();
      if (step.endpointId === endpoint.id) continue;
      const target = byId.get(step.endpointId);
      const label = step.label?.trim() || target?.name || 'Endpoint auxiliar';
      if (!target || !target.enabled) {
        trace.push({
          phase,
          endpointId: step.endpointId,
          label,
          method: target?.method,
          status: 'skipped',
          detail: !target ? 'Endpoint não encontrado' : 'Endpoint desativado',
        });
        if (step.onError === 'abort') {
          throw new RestExecutionError('UPSTREAM_ERROR', `Falha na etapa "${label}": endpoint indisponível.`, mutationDispatched);
        }
        continue;
      }
      const stepStart = performance.now();
      try {
        const hookParams: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(step.params ?? {})) {
          const key = k.trim();
          if (!key) continue;
          hookParams[key] = resolveInputTemplate(String(v), input);
        }
        const hookInput: RestCallInput = {
          ...(Object.keys(hookParams).length ? { params: hookParams } : {}),
          ...(step.body !== undefined && target.method !== 'GET' ? { body: resolveHookBody(step.body, input) } : {}),
        };
        let capturedJson: unknown = undefined;
        const extracts = phase === 'pre' ? (step.extract ?? []) : [];
        const subRes = await executeRestEndpoint(target, hookInput, signal, {
          depth: depth + 1,
          onRawJson: extracts.length > 0 ? (parsed) => { capturedJson = parsed; } : undefined,
        });

        let injectedCount = 0;
        if (phase === 'pre' && subRes.ok && extracts.length > 0) {
          const sourceObj = capturedJson !== undefined ? capturedJson : subRes.body;
          for (const ext of extracts) {
            const rawVal = sourceObj && typeof sourceObj === 'object' ? extractJsonPath(sourceObj, ext.fromPath) : undefined;
            if (rawVal === undefined || rawVal === null) continue;
            const strVal = typeof rawVal === 'object' ? JSON.stringify(rawVal) : String(rawVal);
            const finalVal = `${ext.prefix ?? ''}${strVal}`;
            const isSec = Boolean(ext.secret ?? true) || (ext.target === 'header' && isSensitiveHeader(ext.targetName));
            if (isSec) {
              if (strVal) injectedSecrets.push(strVal);
              if (finalVal) injectedSecrets.push(finalVal);
            }
            if (ext.target === 'header') {
              injectedHeaders.push({ name: ext.targetName, value: finalVal, secret: isSec });
            } else if (ext.target === 'query') {
              injectedQuery[ext.targetName] = finalVal;
            } else if (ext.target === 'path') {
              injectedPath[ext.targetName] = finalVal;
            } else if (ext.target === 'body') {
              if (ext.targetName !== '__proto__' && ext.targetName !== 'constructor' && ext.targetName !== 'prototype') {
                injectedBodyFields[ext.targetName] = ext.prefix ? finalVal : rawVal;
              }
            }
            injectedCount++;
          }
        }

        trace.push({
          phase,
          endpointId: target.id,
          label,
          method: target.method,
          status: subRes.ok ? 'ok' : 'error',
          httpStatus: subRes.status,
          durationMs: Math.round(performance.now() - stepStart),
          detail: injectedCount > 0 ? `HTTP ${subRes.status} · ${injectedCount} campo${injectedCount > 1 ? 's' : ''} injetado${injectedCount > 1 ? 's' : ''}` : `HTTP ${subRes.status}`,
        });
        if (!subRes.ok && step.onError === 'abort') {
          throw new RestExecutionError('UPSTREAM_ERROR', `Falha na etapa "${label}" (HTTP ${subRes.status}).`, mutationDispatched);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro na requisição auxiliar';
        trace.push({
          phase,
          endpointId: target.id,
          label,
          method: target.method,
          status: 'error',
          durationMs: Math.round(performance.now() - stepStart),
          detail: msg.slice(0, 140),
        });
        if (step.onError === 'abort') throw err;
      }
    }
  };

  try {
    check();
    if (!endpoint.enabled) throw new RestValidationError('Endpoint desativado.');
    if (hooks.pre.length) await runHookList('pre', hooks.pre);

    const mappings = parseUrlParams(endpoint.urlParams);
    const method = endpoint.method;
    const allowsBody = method !== 'GET';
    const baseEffective: RestCallInput =
      !allowsBody && isPlainObject(input.body) && !input.params && !input.query
        ? { ...input, params: input.body, body: undefined } : input;
    const mergedBody =
      allowsBody && Object.keys(injectedBodyFields).length > 0
        ? { ...(isPlainObject(baseEffective.body) ? baseEffective.body : {}), ...injectedBodyFields }
        : baseEffective.body;
    const effectiveInput: RestCallInput = {
      ...baseEffective,
      ...(Object.keys(injectedPath).length ? { pathParams: { ...(baseEffective.pathParams ?? {}), ...injectedPath } } : {}),
      ...(Object.keys(injectedQuery).length ? { query: { ...(baseEffective.query ?? {}), ...injectedQuery } } : {}),
      ...(mergedBody !== undefined ? { body: mergedBody } : {}),
    };
    const storedHeaders = decryptEndpointHeaders(endpoint.headers);
    assertRestInputBounds(endpoint, effectiveInput, storedHeaders);
    assertProtectedInputs(mappings, input);
    assertProtectedInputs(mappings, effectiveInput);
    if (method === 'GET' && isPlainObject(input.body)) assertProtectedInputs(mappings, {params:input.body});
    const hasBody = allowsBody && effectiveInput.body !== undefined;
    let currentBody: string | undefined = hasBody
      ? typeof effectiveInput.body === 'string' ? effectiveInput.body : JSON.stringify(effectiveInput.body)
      : undefined;
    if (currentBody !== undefined && Buffer.byteLength(currentBody) > MAX_REQUEST_BYTES) inputLimit();
    // Validação do inputSchema (para métodos com corpo, ou se corpo foi explicitamente fornecido)
    if (allowsBody && isPlainObject(endpoint.inputSchema) && Object.keys(endpoint.inputSchema).length > 0) {
      const schema = endpoint.inputSchema;
      const hasRequired = Array.isArray(schema.required) && schema.required.length > 0;
      if (effectiveInput.body === undefined && hasRequired) {
        const errs = validateJsonSchema(schema, {});
        throw new RestValidationError(`Corpo (body) obrigatório para "${endpoint.slug}": ${errs.join('; ')}`, errs);
      }
      if (effectiveInput.body !== undefined) {
        const errs = validateJsonSchema(schema, effectiveInput.body);
        if (errs.length) {
          throw new RestValidationError(`Corpo (body) inválido para "${endpoint.slug}": ${errs.join('; ')}`, errs);
        }
      }
    }

    const prepared = await prepareRestReferences(endpoint, storedHeaders, mappings, signal);
    // Variable protegida ou Secret em query oculta: redirecionamento negado (a URL carrega valor protegido).
    const protectedUrl = mappings.some(m=>m.variableRef || m.valueParts?.some(p=>'ref' in p && p.ref.kind==='secret'));
    // Com query padrão oculta, a URL final não volta para o agente (só a origem).
    const maskUrl = protectedUrl || mappings.some(m=>m.hidden);
    const initialUrl = await buildEndpointUrl(endpoint.url, prepared.mappings, effectiveInput, signal);
    const resolved = await prepared.resolveHeaders(initialUrl);
    const instance = endpoint.serviceId && endpoint.useServiceAuth !== false
      ? await abortable(prisma.restService.findFirst({
        where: { id: endpoint.serviceId, userId: endpoint.userId, definitionId: { not: null } },
        select: { baseUrl: true, instanceHeaders: true },
      }), signal)
      : null;
    const assertInstanceDestination = (url: URL) => {
      if (instance && !isInstanceDestination(instance.baseUrl, url)) {
        throw new RestValidationError('O endpoint precisa usar a URL base da instância para herdar sua autenticação.');
      }
    };
    assertInstanceDestination(initialUrl);
    const instanceHeaders = instance?.instanceHeaders ? decryptEndpointHeaders(instance.instanceHeaders) : [];
    const configuredHeaders = applyInstanceHeaders(resolved.headers, instanceHeaders);
    const defaultHeaders = [...configuredHeaders];

    // Herança automática da autenticação gerenciada do serviço (OAuth 2.0 / Custom Token)
    let serviceAuth: ResolvedServiceAuth | null = null;
    if (endpoint.serviceId && endpoint.useServiceAuth !== false) {
      const authStart = performance.now();
      serviceAuth = await resolveServiceAuthHeader(endpoint.serviceId, endpoint.userId, {
        endpointId: endpoint.id,
        signal,
      });
      if (serviceAuth) {
        if (isOmieCredentialField(serviceAuth.headerName)) throw new RestValidationError('Campo de credencial reservado ao Omie.');
        trace.push({
          phase: 'service_auth',
          label: 'Autenticação da API',
          status: 'ok',
          durationMs: Math.round(performance.now() - authStart),
          detail: `Header ${serviceAuth.headerName} pronto`,
        });
        const lowerAuthName = serviceAuth.headerName.toLowerCase();
        const filtered = defaultHeaders.filter((h) => h.name.toLowerCase() !== lowerAuthName);
        filtered.push({
          name: serviceAuth.headerName,
          value: serviceAuth.headerValue,
          secret: true,
        });
        defaultHeaders.length = 0;
        defaultHeaders.push(...filtered);
      }
    }

    // Injeta headers extraídos de pré-chamadas (sobrescrevendo com prioridade e proteção)
    for (const inh of injectedHeaders) {
      const lowerName = inh.name.toLowerCase();
      const filtered = defaultHeaders.filter((h) => h.name.toLowerCase() !== lowerName);
      filtered.push(inh);
      defaultHeaders.length = 0;
      defaultHeaders.push(...filtered);
    }

    assertRestInputBounds(endpoint, effectiveInput, defaultHeaders);
    const omieCredentials = configuredHeaders.filter(h => isOmieCredentialField(h.name));
    if (omieCredentials.length) {
      const operation = omieReadOperation(initialUrl);
      if (method !== 'POST' || !operation || omieCredentials.length !== OMIE_CREDENTIAL_FIELDS.length) {
        throw new RestValidationError('Configure as duas credenciais em uma operação oficial de leitura do Omie.');
      }
      const [appKey, appSecret] = OMIE_CREDENTIAL_FIELDS.map(name =>
        omieCredentials.find(h => h.secret && h.name.toLowerCase() === name.toLowerCase())?.value,
      );
      if (!appKey || !appSecret) throw new RestValidationError('Informe o App Key e o App Secret do Omie nos campos secretos do endpoint.');
      const params = isPlainObject(effectiveInput.body) ? effectiveInput.body : {};
      const pagina = params.pagina ?? 1;
      const registros = params.registros_por_pagina ?? 50;
      if (typeof pagina !== 'number' || !Number.isSafeInteger(pagina) || pagina < 1
        || typeof registros !== 'number' || !Number.isSafeInteger(registros) || registros < 1 || registros > 50) {
        throw new RestValidationError('Informe uma página positiva e entre 1 e 50 registros por página no Omie.');
      }
      currentBody = JSON.stringify({
        call: operation.call,
        app_key: appKey,
        app_secret: appSecret,
        param: [{ pagina, registros_por_pagina: registros, apenas_importado_api: 'N' }],
      });
      if (Buffer.byteLength(currentBody) > MAX_REQUEST_BYTES) inputLimit();
    }
    const currentHeaders = mergeEndpointHeaders(defaultHeaders, effectiveInput.headers, currentBody !== undefined);
    if (omieCredentials.length) {
      // As credenciais e o envelope só podem sair como JSON para a operação cadastrada acima.
      for (const key of Object.keys(currentHeaders)) {
        if (key.toLowerCase() === 'content-type') delete currentHeaders[key];
      }
      currentHeaders['Content-Type'] = 'application/json';
    }
    // Defaults Accept/Content-Type are not counted as user-supplied fields.
    const userNames = new Set([...defaultHeaders.map(h => h.name.toLowerCase()), ...Object.keys(effectiveInput.headers ?? {}).map(h => h.toLowerCase())]);
    if (userNames.size > 30) inputLimit();
    const secrets = [
      ...resolved.secrets,
      ...prepared.urlSecrets,
      ...injectedSecrets,
      ...instanceHeaders.map(h => h.value),
      ...omieCredentials.map(h => h.value),
      ...(serviceAuth ? [serviceAuth.secretValue, serviceAuth.headerValue] : []),
      ...defaultHeaders.filter(h => h.secret || isSensitiveHeader(h.name)).map(h => h.value),
      ...Object.entries(currentHeaders).filter(([name]) => isSensitiveHeader(name)).map(([, value]) => value),
    ].filter(Boolean);
    const sensitive = secrets.length > 0;
    let variants = sensitiveVariants(secrets);
    check();

    const dispatchWithRedirects = async (startUrl: URL, startMethod: string, startBody: string | undefined) => {
      let url = startUrl;
      let m = startMethod;
      let b = startBody;
      let response: Response | null = null;
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        check();
        response = await pinnedHttpRequest(url, {
          method: m,
          headers: currentHeaders,
          body: m === 'GET' || m === 'HEAD' ? undefined : b,
          signal,
          sensitive,
          onDispatch: () => {
            check();
            if (m !== 'GET' && m !== 'HEAD') mutationDispatched = true;
          },
        });
        if (response.status >= 300 && response.status < 400) {
          const location = response.headers.get('location');
          if (!location) break;
          void response.body?.cancel().catch(() => undefined);
          if (protectedUrl || omieCredentials.length) throw new RestReferenceError();
          if (hop === MAX_REDIRECTS) throw new NetworkPolicyError('REDIRECT_LIMIT', 'Limite de redirecionamentos atingido');
          if (/[\\\u0000-\u0020\u007f]/.test(location) || location.includes('#')) {
            throw new NetworkPolicyError('URL_INVALID', 'Localização de redirecionamento inválida');
          }
          const nextUrl = parsePublicUrl(new URL(location, url).toString());
          assertRedirectOrigin(url, nextUrl);
          assertInstanceDestination(nextUrl);

          if (response.status === 303 || ((response.status === 301 || response.status === 302) && m === 'POST')) {
            m = 'GET';
            b = undefined;
          }
          url = nextUrl;
          continue;
        }
        break;
      }
      return { response, finalUrl: url };
    };

    const mainStart = performance.now();
    let { response: res, finalUrl: currentUrl } = await dispatchWithRedirects(initialUrl, method, currentBody);

    // Retry automático (máximo 1 vez) em 401/403 quando o token gerenciado do serviço pode ter expirado/sido revogado
    if (
      res &&
      serviceAuth &&
      endpoint.serviceId &&
      ((res.status === 401 && serviceAuth.retryOn401) || (res.status === 403 && serviceAuth.retryOn403))
    ) {
      void res.body?.cancel().catch(() => undefined);
      const refreshStart = performance.now();
      const refreshed = await resolveServiceAuthHeader(endpoint.serviceId, endpoint.userId, {
        endpointId: endpoint.id,
        forceRefresh: true,
        previousToken: serviceAuth.secretValue,
        signal,
      });
      if (refreshed) {
        trace.push({
          phase: 'service_auth',
          label: 'Renovação automática de token',
          status: 'ok',
          durationMs: Math.round(performance.now() - refreshStart),
          detail: `Retry após HTTP ${res.status}`,
        });
        for (const existingKey of Object.keys(currentHeaders)) {
          if (existingKey.toLowerCase() === refreshed.headerName.toLowerCase()) delete currentHeaders[existingKey];
        }
        currentHeaders[refreshed.headerName] = refreshed.headerValue;
        secrets.push(refreshed.secretValue, refreshed.headerValue);
        variants = sensitiveVariants(secrets);
        const retried = await dispatchWithRedirects(initialUrl, method, currentBody);
        res = retried.response;
        currentUrl = retried.finalUrl;
      }
    }

    if (!res) throw new RestExecutionError('UPSTREAM_ERROR', 'Falha na comunicação com a API de destino.');
    const metadataOnly = sensitive && endpoint.responsePolicy !== 'redacted_body';
    // Arquivo só é guardado quando o agente pode receber o corpo.
    const fileStore = res.ok && !metadataOnly ? options?.fileStore : undefined;
    const received = await readBoundedBody(res, signal, fileStore ? MAX_FILE_RESPONSE_BYTES : MAX_RESPONSE_BYTES,
      async () => { releaseLarge = await largeResponses.enter(signal); });
    check();
    let truncated = received.truncated;
    const content = received.bytes.toString('utf8');
    const text = truncated ? '' : content;
    if (options?.onRawJson && res.ok && !truncated && text.length > 0) {
      try {
        options.onRawJson(JSON.parse(text));
      } catch {
        /* resposta não-JSON: ignora extração */
      }
    }
    let redacted = metadataOnly || !res.ok || truncated || containsSensitive(text, variants);
    let parsedBody: unknown = null;
    const rawContentType = res.headers.get('content-type');
    if (!redacted) {
      parsedBody = text;
      if (text.length > 0 && ((rawContentType && /json/i.test(rawContentType)) || /^[\s]*[\[{]/.test(text))) {
        try {
          parsedBody = JSON.parse(text);
          // Detect JSON-unescaped representations too, including property names.
          if (containsSensitive(JSON.stringify(parsedBody), variants)) redacted = true;
        } catch { if (sensitive) redacted = true; else parsedBody = text; }
      }
    }
    if (!redacted && parsedBody !== null && typeof parsedBody === 'object') {
      parsedBody = projectToOutputSchema(parsedBody, endpoint.outputSchema);
    }
    if (!redacted && fileStore) {
      if (isFileType(rawContentType)) {
        parsedBody = await fileStore.save({ bytes: received.bytes, contentType: mediaType(rawContentType) });
      } else {
        const files = findEmbeddedFiles(parsedBody);
        // O link abre sem login, então o conteúdo decodificado também não pode levar credencial.
        redacted = files.some(({ file }) => variants.some((secret) => file.bytes.includes(secret)));
        if (!redacted) for (const { file, replaceWith } of files) replaceWith(await fileStore.save(file));
      }
      if (received.bytes.length > MAX_RESPONSE_BYTES && Buffer.byteLength(JSON.stringify(parsedBody)) > MAX_RESPONSE_BYTES) {
        truncated = true;
        redacted = true;
      }
    }
    const raw = options?.includeRawBody && depth === 0
      ? buildRawResponse(res, content, truncated, variants)
      : undefined;
    const safeUrl = maskUrl || sensitive || !res.ok || truncated ? currentUrl.origin : currentUrl.toString();
    const contentType = sensitive || !res.ok || truncated || !rawContentType || rawContentType.length > 128
      ? null : rawContentType;
    check();

    trace.push({
      phase: 'main',
      endpointId: endpoint.id,
      label: endpoint.name,
      method,
      status: res.ok && !truncated ? 'ok' : 'error',
      httpStatus: res.status,
      durationMs: Math.round(performance.now() - mainStart),
      detail: `HTTP ${res.status}`,
    });

    if (res.ok && !truncated && hooks.post.length) {
      await runHookList('post', hooks.post);
    }

    return {
      endpoint: containsSensitive(endpoint.slug, variants) ? '' : endpoint.slug,
      method, url: containsSensitive(safeUrl, variants) ? '' : safeUrl,
      status: res.status, ok: res.ok && !truncated, durationMs: Math.round(performance.now() - started),
      contentType, body: redacted ? null : parsedBody,
      ...(redacted ? { redacted: true } : {}),
      ...(truncated ? { truncated: true, code: 'REST_RESPONSE_LIMIT', outcomeUnknown: mutationDispatched }
        : !res.ok ? { code: 'UPSTREAM_HTTP_ERROR' } : {}),
      ...(depth === 0 ? { trace } : {}),
      ...(raw ? { raw } : {}),
    };
  } catch (error) {
    if (timer.aborted || performance.now() - started >= timeoutMs || (error instanceof RestExecutionError && error.code === 'REST_TIMEOUT')
      || (parentSignal?.aborted && parentSignal.reason?.name === 'TimeoutError')) {
      throw new RestExecutionError('REST_TIMEOUT', 'Tempo limite da execução REST atingido.', mutationDispatched);
    }
    if (parentSignal?.aborted) throw new RestExecutionError('REST_CANCELLED', 'Execução REST cancelada.', mutationDispatched);
    if (error instanceof RestReferenceError) throw new RestExecutionError('REST_REFERENCE_INVALID', error.message, mutationDispatched);
    if (error instanceof RestServiceAuthError) {
      throw new RestExecutionError(error.code, error.message, mutationDispatched);
    }
    if (error instanceof RestValidationError) throw error;
    const code = error instanceof NetworkPolicyError || error instanceof RestExecutionError ? error.code : 'UPSTREAM_ERROR';
    const safe = publicRestError(new RestExecutionError(code, '', mutationDispatched));
    throw new RestExecutionError(safe.code, safe.error, safe.outcomeUnknown);
  } finally {
    releaseLarge();
  }
}

// ------------------------------------------------------------------ MCP nativo Plugway REST

export function configuredEndpointIds(inst: { config: string }): string[] | null {
  const cfg = decryptJson<InstallationConfig>(inst.config, { values: {} });
  if (Array.isArray(cfg.endpointIds) && cfg.endpointIds.length > 0) return cfg.endpointIds;
  return null;
}

/** Interseção entre escopo da instalação (endpointIds) e escopo da credencial (allowedEndpoints). */
export function intersectEndpointIds(
  installationIds: string[] | null,
  grantAllowedEndpoints?: string[] | null,
): string[] | null {
  if (grantAllowedEndpoints == null) return installationIds;
  if (installationIds == null) return [...new Set(grantAllowedEndpoints)];
  const grantSet = new Set(grantAllowedEndpoints);
  return installationIds.filter((id) => grantSet.has(id));
}

type RestEndpointWithService = RestEndpoint & {
  service?: { id: string; slug: string; name: string } | null;
};

async function scopedEndpoints(
  inst: { userId: string; config: string },
  grantAllowedEndpoints?: string[] | null,
): Promise<RestEndpointWithService[]> {
  const allowedIds = intersectEndpointIds(configuredEndpointIds(inst), grantAllowedEndpoints);
  if (allowedIds !== null && allowedIds.length === 0) return [];
  return prisma.restEndpoint.findMany({
    where: {
      userId: inst.userId,
      enabled: true,
      ...(allowedIds ? { id: { in: allowedIds } } : {}),
    },
    include: { service: { select: { id: true, slug: true, name: true } } },
    orderBy: { slug: 'asc' },
  });
}

function summarizeEndpoint(ep: RestEndpointWithService) {
  const urlParams = parseUrlParams(ep.urlParams);
  const headers = decryptEndpointHeaders(ep.headers);
  return {
    slug: ep.slug,
    name: ep.name,
    description: ep.description,
    method: ep.method,
    url: ep.url,
    service: ep.service ? { slug: ep.service.slug, name: ep.service.name } : null,
    urlParams: publicMappings(urlParams),
    inputSchema: ep.inputSchema ?? null,
    outputSchema: ep.outputSchema ?? null,
    configuredHeaders: headers.map((h) => ({
      name: h.name,
      protected: h.secret || isSensitiveHeader(h.name) || hasReferenceSyntax(h.value),
      ...(h.secret || isSensitiveHeader(h.name) || hasReferenceSyntax(h.value) ? {} : { defaultValue: h.value }),
    })),
  };
}

/** Gera as tools do MCP nativo Plugway REST, refletindo os endpoints ativos visíveis para a instalação/credencial. */
export async function builtinToolsFor(
  inst: { userId: string; config: string },
  grantAllowedEndpoints?: string[] | null,
): Promise<CachedTool[]> {
  const endpoints = await scopedEndpoints(inst, grantAllowedEndpoints);
  const shortList = endpoints
    .slice(0, 15)
    .map((e) => `${e.slug} (${e.method}${e.service ? ` @${e.service.slug}` : ''}${e.description ? `: ${e.description.slice(0, 60)}` : e.name ? `: ${e.name}` : ''})`)
    .join('; ');
  const fullInstructions = endpoints.length
    ? [
        `Endpoints REST disponíveis (${endpoints.length}):`,
        ...endpoints.slice(0, 60).map((e) => {
          const params = parseUrlParams(e.urlParams);
          const visible = params.filter((p) => !p.hidden);
          const pInfo = visible.length
            ? ` [urlParams: ${visible
                .map((p) => {
                  const key = p.variableRef ? `${p.name} (protegido)` : p.sourceKey || p.name;
                  const multi = p.in === 'query' && p.multiple ? '[]' : '';
                  return `${p.in}:${key}${multi}${p.required ? '*' : ''}`;
                })
                .join(', ')}]`
            : '';
          const sInfo = e.service ? ` [serviço: ${e.service.slug}]` : '';
          return `- ${e.slug} (${e.method} ${e.url})${sInfo}${pInfo}${e.description ? ` — ${e.description}` : ''}`;
        }),
        'Use get_api_endpoint({ slug }) para ver inputSchema, outputSchema e mapeamento completo antes de chamar call_api_endpoint. Parâmetros marcados com [] ou multiple:true aceitam array de valores (ex.: { "id": ["1", "2"] }).',
      ]
        .join('\n')
        .slice(0, 4000)
    : 'Nenhum endpoint REST cadastrado ainda. Cadastre em Endpoints REST no painel do Plugway.';

  return [
    {
      name: 'list_api_endpoints',
      description:
        'Lista ou busca os endpoints de API REST configurados pelo usuário no Plugway, agrupáveis por serviço (app), incluindo slug, método HTTP, mapeamento de parâmetros de URL (path/query), inputSchema e outputSchema.' +
        (shortList ? ` Endpoints: ${shortList.slice(0, 400)}` : ''),
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Filtro opcional por slug, nome, descrição, serviço ou URL.' },
          method: { type: 'string', enum: [...HTTP_METHODS], description: 'Filtra por método HTTP.' },
          service: { type: 'string', description: 'Filtra por slug ou nome do serviço (app) ao qual o endpoint pertence.' },
        },
      },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'get_api_endpoint',
      description:
        'Retorna o contrato completo de um endpoint REST pelo slug: serviço (app), método HTTP, URL, mapeamento de parâmetros de URL (path e query, incluindo parâmetros múltiplos/array), inputSchema (corpo da requisição), outputSchema (corpo da resposta) e cabeçalhos pré-configurados.',
      inputSchema: {
        type: 'object',
        required: ['slug'],
        properties: {
          slug: { type: 'string', description: 'Slug do endpoint REST configurado no Plugway.' },
        },
      },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'call_api_endpoint',
      description:
        'Executa uma chamada HTTP REST para um endpoint salvo no Plugway passando seu slug, parâmetros de URL (pathParams/query/params), corpo (body) conforme inputSchema e cabeçalhos extras (headers) para enriquecer os padrões.' +
        (shortList ? ` Endpoints: ${shortList.slice(0, 400)}` : ''),
      instructions: fullInstructions,
      inputSchema: {
        type: 'object',
        required: ['slug'],
        properties: {
          slug: { type: 'string', description: 'Slug do endpoint REST configurado no Plugway.' },
          params: {
            type: 'object',
            description:
              'Parâmetros de URL (path e query) usando a chave MCP configurada (sourceKey) ou o nome do parâmetro. Para parâmetros com multiple:true (ex.: id[]), envie um array de valores (ex.: ["1", "2"]) que será expandido na query string.',
          },
          pathParams: {
            type: 'object',
            description: 'Parâmetros de path para substituir placeholders {nome} na URL.',
          },
          query: {
            type: 'object',
            description:
              'Parâmetros de query string (?chave=valor) enviados na URL (especialmente em chamadas GET). Aceita arrays para parâmetros repetíveis (ex.: { "id": ["1", "2"] } -> ?id[]=1&id[]=2).',
          },
          body: {
            description: 'Corpo JSON da requisição (POST, PUT, PATCH, DELETE), validado contra o inputSchema do endpoint.',
          },
          headers: {
            type: 'object',
            additionalProperties: { type: 'string' },
            description: 'Cabeçalhos HTTP adicionais para enriquecer os cabeçalhos padrões pré-configurados no endpoint.',
          },
        },
      },
      annotations: { readOnlyHint: false, openWorldHint: true },
    },
  ];
}

function mcpJson(value: unknown, isError = false): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) }], ...(isError ? { isError: true } : {}) };
}

function mcpFail(text: string): CallToolResult {
  return { content: [{ type: 'text', text }], isError: true };
}

/** Executa uma tool do MCP nativo Plugway REST. */
export async function callBuiltinTool(
  inst: LoadedInstallation,
  toolName: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
  grantAllowedEndpoints?: string[] | null,
  fileStore?: ResponseFileStore,
): Promise<CallToolResult> {
  const endpoints = await scopedEndpoints(inst, grantAllowedEndpoints);

  if (toolName === 'list_api_endpoints') {
    const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    const method = typeof args.method === 'string' ? args.method.toUpperCase() : '';
    const service = typeof args.service === 'string' ? args.service.trim().toLowerCase() : '';
    const filtered = endpoints.filter(
      (e) =>
        (!method || e.method === method) &&
        (!service || (e.service != null && (e.service.slug.toLowerCase() === service || e.service.name.toLowerCase().includes(service)))) &&
        (!q || `${e.slug} ${e.name} ${e.description} ${e.url} ${e.service?.slug ?? ''} ${e.service?.name ?? ''}`.toLowerCase().includes(q)),
    );
    return mcpJson({
      endpoints: filtered.map(summarizeEndpoint),
      total: filtered.length,
      next: 'Use call_api_endpoint({ slug, params, pathParams, query, body, headers }) para executar um endpoint.',
    });
  }

  if (toolName === 'get_api_endpoint') {
    const slug = typeof args.slug === 'string' ? args.slug.trim().toLowerCase() : '';
    if (!slug) return mcpFail('Informe o parâmetro "slug".');
    const ep = endpoints.find((e) => e.slug === slug);
    if (!ep) return mcpFail('Endpoint não encontrado ou fora do escopo.');
    return mcpJson(summarizeEndpoint(ep));
  }

  if (toolName === 'call_api_endpoint') {
    const slug = typeof args.slug === 'string' ? args.slug.trim().toLowerCase() : '';
    if (!slug) return mcpFail('Informe o parâmetro "slug" do endpoint REST.');
    const ep = endpoints.find((e) => e.slug === slug);
    if (!ep) return mcpFail('Endpoint não encontrado ou fora do escopo.');

    const extraHeaders: Record<string, string> = {};
    if (isPlainObject(args.headers)) {
      for (const [k, v] of Object.entries(args.headers)) {
        if (v !== undefined && v !== null) extraHeaders[k] = String(v);
      }
    }

    try {
      const result = await executeRestEndpoint(ep, {
        params: isPlainObject(args.params) ? args.params : undefined,
        pathParams: isPlainObject(args.pathParams) ? args.pathParams : undefined,
        query: isPlainObject(args.query) ? args.query : undefined,
        body: args.body,
        headers: extraHeaders,
      }, signal, { fileStore });
      return { ...mcpJson(result, !result.ok), _meta: { ...(result.endpoint ? { 'plugway/endpoint': result.endpoint } : {}), ...(result.code ? { 'plugway/error_code': result.code } : {}) } };
    } catch (err) {
      const safe = publicRestError(err, err instanceof RestValidationError);
      return { ...mcpJson(safe, true), _meta: { 'plugway/error_code': safe.code } };
    }
  }

  const directEp = endpoints.find((e) => e.slug === toolName.trim().toLowerCase());
  if (directEp) {
    return callBuiltinTool(inst, 'call_api_endpoint', { ...args, slug: directEp.slug }, signal, grantAllowedEndpoints, fileStore);
  }

  return mcpFail('Tool não existe no Plugway REST. Use list_api_endpoints, get_api_endpoint ou call_api_endpoint.');
}

/** Atualiza o ToolCache de todas as instalações builtin do usuário após alterações nos endpoints REST. */
export async function refreshUserBuiltinInstallations(userId: string) {
  const insts = await prisma.installation.findMany({
    where: { userId, transport: 'builtin', status: { not: 'disabled' } },
    include: { template: true },
  });
  for (const inst of insts) {
    const tools = await builtinToolsFor(inst);
    await prisma.toolCache.upsert({
      where: { installationId: inst.id },
      create: { installationId: inst.id, tools: tools as object[] },
      update: { tools: tools as object[], refreshedAt: new Date() },
    });
    if (inst.status !== 'ok') {
      await prisma.installation.update({ where: { id: inst.id }, data: { status: 'ok', lastError: null } });
    }
  }
}
