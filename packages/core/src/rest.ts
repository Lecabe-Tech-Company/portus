import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { decryptJson, encryptJson } from './crypto';
import { prisma, type HttpMethod, type RestEndpoint } from './db';
import { assertPublicUrl, parsePublicUrl, NetworkPolicyError } from './net';
import { pinnedHttpRequest, assertRedirectOrigin, isSensitiveHeader } from './pinned-http';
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
  description: z.string().trim().max(500).optional().default(''),
  required: z.boolean().default(false),
  defaultValue: z.string().max(1000).optional().default(''),
});
export type UrlParamMapping = z.infer<typeof urlParamMappingSchema>;
export const urlParamsSchema = z.array(urlParamMappingSchema).max(50);

export const restHeaderInputSchema = z.object({
  name: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{1,100}$/, 'Nome de cabeçalho inválido'),
  value: z.string().max(8192).optional().default(''),
  secret: z.boolean().default(true),
});

export interface RestHeaderSecret {
  name: string;
  value: string;
  /** Se true, fica mascarado na UI e protegido contra sobrescrita pelo agente na chamada MCP. */
  secret: boolean;
}

export interface RestHeadersPayload {
  headers: RestHeaderSecret[];
}

export interface MaskedRestHeader {
  name: string;
  value: string | null;
  secret: boolean;
  valueSet: boolean;
}

export interface RestCallInput {
  params?: Record<string, unknown>;
  pathParams?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: unknown;
  headers?: Record<string, string>;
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
}

export class RestValidationError extends Error {
  constructor(
    message: string,
    readonly details: string[] = [],
  ) {
    super(message);
  }
}

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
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

export function maskEndpointHeaders(headers: RestHeaderSecret[]): MaskedRestHeader[] {
  return headers.map((h) => ({
    name: h.name,
    value: h.secret ? null : h.value,
    secret: h.secret,
    valueSet: Boolean(h.value),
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
): Promise<URL> {
  const baseCheck = await assertPublicEndpointUrl(baseUrl);
  const params = isPlainObject(input.params) ? input.params : {};
  const pathParams = isPlainObject(input.pathParams) ? input.pathParams : {};
  const query = isPlainObject(input.query) ? input.query : {};

  const pathMappings = new Map<string, UrlParamMapping>();
  const queryMappings: UrlParamMapping[] = [];
  for (const m of mappings) {
    if (m.in === 'path') pathMappings.set(m.name, m);
    else queryMappings.push(m);
  }

  const consumedQueryKeys = new Set<string>();
  const consumedParamKeys = new Set<string>();

  const pickPathValue = (placeholder: string, m?: UrlParamMapping): unknown => {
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
    if (src && query[src] !== undefined) {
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

    if (val === undefined || val === null || val === '') {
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

  return assertPublicUrl(url.toString());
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
    if (BLOCKED_HEADERS.has(lower)) continue;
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
      if (BLOCKED_HEADERS.has(lower) || protectedNames.has(lower)) continue;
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

// ------------------------------------------------------------------ Execução HTTP

async function readBoundedText(res: Response): Promise<{ text: string; truncated: boolean }> {
  if (!res.body) return { text: await res.text(), truncated: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let truncated = false;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    if (total + value.byteLength > MAX_RESPONSE_BYTES) {
      const remaining = MAX_RESPONSE_BYTES - total;
      if (remaining > 0) chunks.push(value.subarray(0, remaining));
      truncated = true;
      await reader.cancel().catch(() => undefined);
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  const merged = Buffer.concat(chunks);
  return { text: merged.toString('utf8'), truncated };
}

/** Executa um endpoint REST salvo pelo usuário com anti-SSRF, validação e merge de headers. */
export async function executeRestEndpoint(endpoint: RestEndpoint, input: RestCallInput): Promise<RestCallResult> {
  if (!endpoint.enabled) {
    throw new RestValidationError(`Endpoint "${endpoint.slug}" está desativado.`);
  }

  const mappings = parseUrlParams(endpoint.urlParams);
  const method = endpoint.method;
  const allowsBody = method !== 'GET';

  // Para GET: se o agente enviou um objeto em `body` mas não em `params`/`query`, aproveita como `params`.
  const effectiveInput: RestCallInput =
    !allowsBody && isPlainObject(input.body) && !input.params && !input.query
      ? { ...input, params: input.body, body: undefined }
      : input;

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

  const targetUrl = await buildEndpointUrl(endpoint.url, mappings, effectiveInput);
  const defaultHeaders = decryptEndpointHeaders(endpoint.headers);
  const hasBody = allowsBody && effectiveInput.body !== undefined;
  const reqHeaders = mergeEndpointHeaders(defaultHeaders, effectiveInput.headers, hasBody);

  const timeoutMs = Math.min(Math.max(endpoint.timeoutMs || 30_000, 1_000), MAX_TIMEOUT_MS);
  const started = Date.now();

  let currentUrl = targetUrl;
  let currentMethod: string = method;
  let currentBody: string | undefined = hasBody
    ? typeof effectiveInput.body === 'string'
      ? effectiveInput.body
      : JSON.stringify(effectiveInput.body)
    : undefined;
  const currentHeaders: Record<string, string> = { ...reqHeaders };
  const sensitive = defaultHeaders.some(h => h.secret && h.value !== '')
    || Object.keys(reqHeaders).some(isSensitiveHeader);
  let res: Response | null = null;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const signal = AbortSignal.timeout(Math.max(1_000, timeoutMs - (Date.now() - started)));
    res = await pinnedHttpRequest(currentUrl, {
      method: currentMethod,
      headers: currentHeaders,
      body: currentMethod === 'GET' || currentMethod === 'HEAD' ? undefined : currentBody,
      signal,
      sensitive,
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) break;
      // Cancel before policy checks: rejected redirects never leave an unread body.
      await res.body?.cancel().catch(() => undefined);
      if (hop === MAX_REDIRECTS) throw new NetworkPolicyError('REDIRECT_LIMIT', 'Limite de redirecionamentos atingido');
      if (/[\\\u0000-\u0020\u007f]/.test(location) || location.includes('#')) {
        throw new NetworkPolicyError('URL_INVALID', 'Localização de redirecionamento inválida');
      }
      const nextUrl = parsePublicUrl(new URL(location, currentUrl).toString());
      assertRedirectOrigin(currentUrl, nextUrl);
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && currentMethod === 'POST')) {
        currentMethod = 'GET';
        currentBody = undefined;
      }
      currentUrl = nextUrl;
      continue;
    }
    break;
  }

  if (!res) throw new Error('Sem resposta do servidor de destino');
  const durationMs = Date.now() - started;
  const contentType = res.headers.get('content-type');
  const { text, truncated } = await readBoundedText(res);

  let parsedBody: unknown = text;
  if (!truncated && text.length > 0) {
    const looksJson = (contentType && /json/i.test(contentType)) || /^[\s]*[\[{]/.test(text);
    if (looksJson) {
      try {
        parsedBody = JSON.parse(text);
      } catch {
        parsedBody = text;
      }
    }
  } else if (truncated) {
    parsedBody = `${text}\n…[resposta truncada em ${MAX_RESPONSE_BYTES} bytes]`;
  }

  return {
    endpoint: endpoint.slug,
    method,
    url: currentUrl.toString(),
    status: res.status,
    ok: res.ok,
    durationMs,
    contentType,
    body: parsedBody,
  };
}

// ------------------------------------------------------------------ MCP nativo Plugway REST

function configuredEndpointIds(inst: LoadedInstallation): string[] | null {
  const cfg = decryptJson<InstallationConfig>(inst.config, { values: {} });
  if (Array.isArray(cfg.endpointIds) && cfg.endpointIds.length > 0) return cfg.endpointIds;
  return null;
}

async function scopedEndpoints(inst: LoadedInstallation): Promise<RestEndpoint[]> {
  const allowedIds = configuredEndpointIds(inst);
  return prisma.restEndpoint.findMany({
    where: {
      userId: inst.userId,
      enabled: true,
      ...(allowedIds ? { id: { in: allowedIds } } : {}),
    },
    orderBy: { slug: 'asc' },
  });
}

function summarizeEndpoint(ep: RestEndpoint) {
  const urlParams = parseUrlParams(ep.urlParams);
  const headers = decryptEndpointHeaders(ep.headers);
  return {
    slug: ep.slug,
    name: ep.name,
    description: ep.description,
    method: ep.method,
    url: ep.url,
    urlParams,
    inputSchema: ep.inputSchema ?? null,
    outputSchema: ep.outputSchema ?? null,
    configuredHeaders: headers.map((h) => ({
      name: h.name,
      protected: h.secret,
      ...(h.secret ? {} : { defaultValue: h.value }),
    })),
  };
}

/** Gera as tools do MCP nativo Plugway REST, refletindo os endpoints ativos do usuário para busca no hub. */
export async function builtinToolsFor(inst: LoadedInstallation): Promise<CachedTool[]> {
  const endpoints = await scopedEndpoints(inst);
  const shortList = endpoints
    .slice(0, 15)
    .map((e) => `${e.slug} (${e.method}${e.description ? `: ${e.description.slice(0, 60)}` : e.name ? `: ${e.name}` : ''})`)
    .join('; ');
  const fullInstructions = endpoints.length
    ? [
        `Endpoints REST disponíveis (${endpoints.length}):`,
        ...endpoints.slice(0, 60).map((e) => {
          const params = parseUrlParams(e.urlParams);
          const pInfo = params.length
            ? ` [urlParams: ${params.map((p) => `${p.in}:${p.sourceKey || p.name}${p.required ? '*' : ''}`).join(', ')}]`
            : '';
          return `- ${e.slug} (${e.method} ${e.url})${pInfo}${e.description ? ` — ${e.description}` : ''}`;
        }),
        'Use get_api_endpoint({ slug }) para ver inputSchema, outputSchema e mapeamento completo antes de chamar call_api_endpoint.',
      ]
        .join('\n')
        .slice(0, 4000)
    : 'Nenhum endpoint REST cadastrado ainda. Cadastre em Endpoints REST no painel do Plugway.';

  return [
    {
      name: 'list_api_endpoints',
      description:
        'Lista ou busca os endpoints de API REST configurados pelo usuário no Plugway, incluindo slug, método HTTP, mapeamento de parâmetros de URL (path/query), inputSchema e outputSchema.' +
        (shortList ? ` Endpoints: ${shortList.slice(0, 400)}` : ''),
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Filtro opcional por slug, nome, descrição ou URL.' },
          method: { type: 'string', enum: [...HTTP_METHODS], description: 'Filtra por método HTTP.' },
        },
      },
      annotations: { readOnlyHint: true },
    },
    {
      name: 'get_api_endpoint',
      description:
        'Retorna o contrato completo de um endpoint REST pelo slug: método HTTP, URL, mapeamento de parâmetros de URL (path e query), inputSchema (corpo da requisição), outputSchema (corpo da resposta) e cabeçalhos pré-configurados.',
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
            description: 'Parâmetros de URL (path e query) usando a chave MCP configurada (sourceKey) ou o nome do parâmetro.',
          },
          pathParams: {
            type: 'object',
            description: 'Parâmetros de path para substituir placeholders {nome} na URL.',
          },
          query: {
            type: 'object',
            description: 'Parâmetros de query string (?chave=valor) enviados na URL (especialmente em chamadas GET).',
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
): Promise<CallToolResult> {
  const endpoints = await scopedEndpoints(inst);

  if (toolName === 'list_api_endpoints') {
    const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    const method = typeof args.method === 'string' ? args.method.toUpperCase() : '';
    const filtered = endpoints.filter(
      (e) =>
        (!method || e.method === method) &&
        (!q || `${e.slug} ${e.name} ${e.description} ${e.url}`.toLowerCase().includes(q)),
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
    if (!ep) {
      const avail = endpoints.map((e) => e.slug).join(', ');
      return mcpFail(`Endpoint "${slug}" não encontrado ou fora do escopo.${avail ? ` Disponíveis: ${avail}` : ''}`);
    }
    return mcpJson(summarizeEndpoint(ep));
  }

  if (toolName === 'call_api_endpoint') {
    const slug = typeof args.slug === 'string' ? args.slug.trim().toLowerCase() : '';
    if (!slug) return mcpFail('Informe o parâmetro "slug" do endpoint REST.');
    const ep = endpoints.find((e) => e.slug === slug);
    if (!ep) {
      const avail = endpoints.map((e) => e.slug).join(', ');
      return mcpFail(`Endpoint "${slug}" não encontrado ou fora do escopo.${avail ? ` Disponíveis: ${avail}` : ''}`);
    }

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
      });
      return mcpJson(result, !result.ok);
    } catch (err) {
      if (err instanceof RestValidationError) {
        return mcpJson({ error: err.message, details: err.details, endpoint: ep.slug }, true);
      }
      const msg = err instanceof Error ? err.message : String(err);
      return mcpFail(`Falha na requisição REST "${ep.slug}" (${ep.method}): ${msg}`);
    }
  }

  const directEp = endpoints.find((e) => e.slug === toolName.trim().toLowerCase());
  if (directEp) {
    return callBuiltinTool(inst, 'call_api_endpoint', { ...args, slug: directEp.slug });
  }

  return mcpFail(`Tool "${toolName}" não existe no Plugway REST. Use list_api_endpoints, get_api_endpoint ou call_api_endpoint.`);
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
