import { parse as parseYaml } from 'yaml';
import type { HttpMethod } from './db';
import { HTTP_METHODS, normalizeUrlParams, type UrlParamMapping } from './rest';

export const MAX_SPEC_BYTES = 10_485_760; // 10 MiB
const MAX_SCHEMA_DEPTH = 16;
const MAX_SCHEMA_BYTES = 64 * 1024;

export type ApiSpecFormat = 'openapi3' | 'swagger2' | 'postman' | 'docs';

export interface DetectedAuthScheme {
  key: string;
  scheme: 'bearer' | 'apiKey' | 'basic' | 'oauth2' | 'other';
  headerName?: string;
  prefix?: string;
  label: string;
  warning?: string;
}

export interface ImportedOperationPreview {
  key: string;
  slug: string;
  name: string;
  description: string;
  method: HttpMethod;
  path: string;
  tags: string[];
  urlParams: UrlParamMapping[];
  suggestedHeaders: { name: string; secret: boolean; description?: string }[];
  inputSchema: Record<string, unknown> | null;
  outputSchema: Record<string, unknown> | null;
  compatible: boolean;
  incompatibleReason?: string;
  warnings: string[];
}

export interface DiscoveredSpecRef {
  url: string;
  label: string;
}

export interface ApiImportPreview {
  detectedFormat: ApiSpecFormat;
  detectedFramework: string;
  specUrl: string | null;
  discoveredSpecs?: DiscoveredSpecRef[];
  serviceSuggestion: {
    name: string;
    slug: string;
    description: string;
    baseUrl: string;
    docsUrl: string | null;
    sourceFormat: string;
  };
  servers: string[];
  authSchemes: DetectedAuthScheme[];
  operations: ImportedOperationPreview[];
  warnings: string[];
  summary: {
    total: number;
    compatible: number;
    incompatible: number;
    truncated: boolean;
  };
}

export class SpecImportError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

class ExternalRefError extends SpecImportError {
  constructor(ref: string) {
    super('EXTERNAL_REF_DENIED', `Referência externa não permitida: ${ref.slice(0, 80)}`);
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** Normaliza texto em slug válido para o Plugway (2–40 chars: a-z, 0-9, hífen). */
export function toPlugwaySlug(raw: string, fallback = 'endpoint'): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  if (cleaned.length >= 2) return cleaned;
  return fallback.slice(0, 40);
}

function uniqueSlug(base: string, used: Set<string>): string {
  const root = toPlugwaySlug(base, 'endpoint');
  if (!used.has(root)) {
    used.add(root);
    return root;
  }
  for (let i = 2; i < 10000; i++) {
    const suffix = `-${i}`;
    const candidate = `${root.slice(0, 40 - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!used.has(candidate)) {
      used.add(candidate);
      return candidate;
    }
  }
  const fallback = `ep-${used.size + 1}`;
  used.add(fallback);
  return fallback;
}

/** Faz parse seguro de JSON ou YAML (rejeita tamanho excessivo, tags customizadas e bombs de aliases). */
export function parseRawSpecDocument(raw: string): Record<string, unknown> {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new SpecImportError('SPEC_EMPTY', 'Informe o documento OpenAPI, Swagger ou Postman.');
  }
  if (Buffer.byteLength(raw, 'utf8') > MAX_SPEC_BYTES) {
    throw new SpecImportError(
      'SPEC_TOO_LARGE',
      `Especificação excede o limite máximo de ${(MAX_SPEC_BYTES / 1024 / 1024).toFixed(0)} MiB.`,
    );
  }
  const trimmed = raw.trim();
  if (trimmed.startsWith('<')) {
    throw new SpecImportError('SPEC_IS_HTML', 'O conteúdo recebido parece ser HTML, não uma especificação JSON/YAML.');
  }
  let parsed: unknown;
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      // Pode ser YAML flow-style; tenta YAML abaixo.
    }
  }
  if (parsed === undefined) {
    // Rejeita tags YAML customizadas (!foo, !!js/function, etc.)
    if (/(^|[\s:,\[\{])![A-Za-z!<>]/.test(trimmed)) {
      throw new SpecImportError('YAML_UNSAFE_TAG', 'Tags customizadas de YAML não são permitidas por segurança.');
    }
    try {
      parsed = parseYaml(trimmed, { maxAliasCount: 50, schema: 'core', uniqueKeys: false });
    } catch (err) {
      throw new SpecImportError('SPEC_PARSE_ERROR', `Falha ao interpretar JSON/YAML: ${(err as Error).message.slice(0, 180)}`);
    }
  }
  if (!isPlainObject(parsed)) {
    throw new SpecImportError('SPEC_INVALID', 'A especificação deve ser um objeto JSON/YAML na raiz.');
  }
  return parsed;
}

/** Detecta se um objeto já parseado corresponde a OpenAPI 3.x, Swagger 2.0 ou Postman Collection v2.x. */
export function detectSpecFormat(doc: Record<string, unknown>): 'openapi3' | 'swagger2' | 'postman' | null {
  if (typeof doc.openapi === 'string' && /^3\.\d+/.test(doc.openapi.trim())) return 'openapi3';
  if (typeof doc.swagger === 'string' && /^2\.\d+/.test(doc.swagger.trim())) return 'swagger2';
  const info = isPlainObject(doc.info) ? doc.info : null;
  if (
    info &&
    Array.isArray(doc.item) &&
    (typeof info._postman_id === 'string' ||
      (typeof info.schema === 'string' && /getpostman\.com\/json\/collection/i.test(info.schema)))
  ) {
    return 'postman';
  }
  return null;
}

// ------------------------------------------------------------------ Resolução local de $ref

function decodeJsonPointerToken(token: string): string {
  return token.replace(/~1/g, '/').replace(/~0/g, '~');
}

function resolveLocalPointer(root: Record<string, unknown>, ref: string): unknown {
  if (!ref.startsWith('#/')) throw new ExternalRefError(ref);
  const parts = ref.slice(2).split('/').map(decodeJsonPointerToken);
  let cur: unknown = root;
  for (const part of parts) {
    if (!isPlainObject(cur) && !Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, unknown>)[part];
    if (cur === undefined) return undefined;
  }
  return cur;
}

function derefObject(root: Record<string, unknown>, node: unknown, seen = new Set<string>()): unknown {
  let cur = node;
  let hops = 0;
  while (isPlainObject(cur) && typeof cur.$ref === 'string') {
    if (hops++ > 12) return undefined;
    const ref = cur.$ref.trim();
    if (!ref.startsWith('#/')) throw new ExternalRefError(ref);
    if (seen.has(ref)) return undefined;
    seen.add(ref);
    cur = resolveLocalPointer(root, ref);
  }
  return cur;
}

function normalizeSchema(
  root: Record<string, unknown>,
  raw: unknown,
  depth = 0,
  visited = new Set<string>(),
): Record<string, unknown> | null {
  if (depth > MAX_SCHEMA_DEPTH || !isPlainObject(raw)) return null;

  if (typeof raw.$ref === 'string') {
    const ref = raw.$ref.trim();
    if (!ref.startsWith('#/')) throw new ExternalRefError(ref);
    if (visited.has(ref)) return { type: 'object' }; // quebra referência circular com fallback seguro
    const target = resolveLocalPointer(root, ref);
    if (!isPlainObject(target)) return null;
    const nextVisited = new Set(visited);
    nextVisited.add(ref);
    return normalizeSchema(root, target, depth + 1, nextVisited);
  }

  // Mescla allOf simples (muito comum em OpenAPI gerado por frameworks)
  if (Array.isArray(raw.allOf) && raw.allOf.length > 0) {
    const mergedProps: Record<string, unknown> = {};
    const mergedReq = new Set<string>();
    let base: Record<string, unknown> = {};
    for (const part of raw.allOf) {
      const resolved = normalizeSchema(root, part, depth + 1, visited);
      if (!resolved) continue;
      if (isPlainObject(resolved.properties)) Object.assign(mergedProps, resolved.properties);
      if (Array.isArray(resolved.required)) {
        for (const r of resolved.required) if (typeof r === 'string') mergedReq.add(r);
      }
      base = { ...base, ...resolved };
    }
    const out: Record<string, unknown> = { ...base };
    if (Object.keys(mergedProps).length) {
      out.type = out.type ?? 'object';
      out.properties = mergedProps;
    }
    if (mergedReq.size) out.required = [...mergedReq];
    delete out.allOf;
    return out;
  }

  const out: Record<string, unknown> = {};
  const copyScalar = [
    'title',
    'description',
    'format',
    'minLength',
    'maxLength',
    'pattern',
    'minimum',
    'maximum',
    'exclusiveMinimum',
    'exclusiveMaximum',
    'minItems',
    'maxItems',
    'uniqueItems',
    'const',
    'nullable',
  ];
  for (const key of copyScalar) {
    if (raw[key] !== undefined) out[key] = raw[key];
  }

  if (typeof raw.type === 'string') {
    out.type = raw.nullable === true ? [raw.type, 'null'] : raw.type;
  } else if (Array.isArray(raw.type)) {
    out.type = raw.type.filter((t): t is string => typeof t === 'string');
  }

  if (Array.isArray(raw.enum)) out.enum = raw.enum.slice(0, 100);

  if (isPlainObject(raw.properties)) {
    const props: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw.properties)) {
      const norm = normalizeSchema(root, v, depth + 1, visited);
      if (norm) props[k] = norm;
    }
    out.properties = props;
    if (!out.type) out.type = 'object';
  }

  if (Array.isArray(raw.required)) {
    const req = raw.required.filter((r): r is string => typeof r === 'string');
    if (req.length) out.required = req;
  }

  if (typeof raw.additionalProperties === 'boolean') {
    out.additionalProperties = raw.additionalProperties;
  } else if (isPlainObject(raw.additionalProperties)) {
    const ap = normalizeSchema(root, raw.additionalProperties, depth + 1, visited);
    if (ap) out.additionalProperties = ap;
  }

  if (isPlainObject(raw.items)) {
    const items = normalizeSchema(root, raw.items, depth + 1, visited);
    if (items) out.items = items;
    if (!out.type) out.type = 'array';
  }

  for (const comb of ['anyOf', 'oneOf'] as const) {
    if (Array.isArray(raw[comb])) {
      const subs = raw[comb]
        .map((s) => normalizeSchema(root, s, depth + 1, visited))
        .filter((s): s is Record<string, unknown> => Boolean(s));
      if (subs.length) out[comb] = subs;
    }
  }

  return Object.keys(out).length ? out : null;
}

function fitSchemaLimit(schema: Record<string, unknown> | null, warnings: string[], label: string): Record<string, unknown> | null {
  if (!schema) return null;
  if (Buffer.byteLength(JSON.stringify(schema), 'utf8') > MAX_SCHEMA_BYTES) {
    warnings.push(`${label} excede 64 KB e foi omitido; configure manualmente se necessário.`);
    return null;
  }
  return schema;
}

function mapParamType(schema: Record<string, unknown> | null, fallback?: unknown): UrlParamMapping['type'] {
  const rawType = schema?.type ?? fallback;
  const t = Array.isArray(rawType) ? rawType.find((x) => x !== 'null') : rawType;
  if (t === 'integer') return 'integer';
  if (t === 'number') return 'number';
  if (t === 'boolean') return 'boolean';
  return 'string';
}

function safeServerUrl(raw: string, fallbackOrigin?: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Rejeita variáveis no host como https://{tenant}.api.com
  const clean = trimmed.replace(/\/+$/, '');
  if (/^https?:\/\//i.test(clean)) {
    const authority = clean.slice(clean.indexOf('://') + 3).split(/[/?#]/, 1)[0];
    if (authority.includes('{') || authority.includes('}')) return null;
    try {
      const u = new URL(clean);
      if (u.username || u.password) return null;
      return `${u.origin}${u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '')}`;
    } catch {
      return null;
    }
  }
  // Caminho relativo como /api/v1 -> resolve contra a origem da URL importada
  if (clean.startsWith('/') && fallbackOrigin) {
    try {
      const u = new URL(clean, fallbackOrigin);
      return `${u.origin}${u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '')}`;
    } catch {
      return null;
    }
  }
  return null;
}

export function inferSchemaFromSample(sample: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 8) return null;
  if (sample === null) return { type: 'null' };
  if (Array.isArray(sample)) {
    const first = sample.length > 0 ? inferSchemaFromSample(sample[0], depth + 1) : null;
    return { type: 'array', ...(first ? { items: first } : {}) };
  }
  if (isPlainObject(sample)) {
    const properties: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(sample)) {
      const child = inferSchemaFromSample(v, depth + 1);
      if (child) properties[k] = child;
    }
    // Não força todos os campos como required na inferência de exemplo (RN-EVO-070).
    return { type: 'object', properties };
  }
  if (typeof sample === 'number') return { type: Number.isInteger(sample) ? 'integer' : 'number' };
  if (typeof sample === 'boolean') return { type: 'boolean' };
  if (typeof sample === 'string') return { type: 'string' };
  return null;
}

function sanitizeDescription(raw: unknown, max = 500): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

// ------------------------------------------------------------------ Parser OpenAPI 3.x & Swagger 2.0

function parseOpenApiOrSwagger(
  doc: Record<string, unknown>,
  format: 'openapi3' | 'swagger2',
  opts: { fallbackOrigin?: string; docsUrl?: string; detectedFramework?: string; specUrl?: string },
): ApiImportPreview {
  const warnings: string[] = [];
  const info = isPlainObject(doc.info) ? doc.info : {};
  const title = typeof info.title === 'string' && info.title.trim() ? info.title.trim().slice(0, 80) : 'API Importada';
  const description = sanitizeDescription(info.description, 1000);

  // Detecta assinatura do Knuckles Scribe dentro de OpenAPI 3.0
  const looksScribe =
    Boolean(opts.detectedFramework?.toLowerCase().includes('scribe')) ||
    (typeof opts.specUrl === 'string' && /docs\.openapi|scribe/i.test(opts.specUrl)) ||
    /knuckles|scribe/i.test(String(info.description ?? '')) ||
    'x-scribe' in doc;
  const detectedFramework =
    opts.detectedFramework ??
    (looksScribe ? 'Knuckles Scribe (OpenAPI 3)' : format === 'openapi3' ? `OpenAPI ${String(doc.openapi ?? '3.0')}` : 'Swagger 2.0');

  // Servers / base URLs
  const servers: string[] = [];
  if (format === 'openapi3' && Array.isArray(doc.servers)) {
    for (const s of doc.servers) {
      if (!isPlainObject(s) || typeof s.url !== 'string') continue;
      let rawUrl = s.url;
      // Substitui server variables com default se houver (mas nunca aceita host variável não resolvido)
      if (isPlainObject(s.variables)) {
        for (const [vk, vv] of Object.entries(s.variables)) {
          if (isPlainObject(vv) && typeof vv.default === 'string') {
            rawUrl = rawUrl.replaceAll(`{${vk}}`, vv.default);
          }
        }
      }
      const resolved = safeServerUrl(rawUrl, opts.fallbackOrigin);
      if (resolved && !servers.includes(resolved)) servers.push(resolved);
      else if (rawUrl.includes('{')) warnings.push(`Servidor com variável de host ignorado por segurança: ${rawUrl.slice(0, 80)}`);
    }
  } else if (format === 'swagger2') {
    const host = typeof doc.host === 'string' ? doc.host.trim() : '';
    const basePath = typeof doc.basePath === 'string' ? doc.basePath.trim() : '';
    const schemes = Array.isArray(doc.schemes)
      ? doc.schemes.filter((s): s is string => s === 'https' || s === 'http')
      : [];
    const preferredScheme = schemes.includes('https') ? 'https' : schemes[0] ?? 'https';
    if (host) {
      const resolved = safeServerUrl(`${preferredScheme}://${host}${basePath}`, opts.fallbackOrigin);
      if (resolved) servers.push(resolved);
    } else if (basePath && opts.fallbackOrigin) {
      const resolved = safeServerUrl(basePath, opts.fallbackOrigin);
      if (resolved) servers.push(resolved);
    }
  }
  if (!servers.length && opts.fallbackOrigin) {
    const fallback = safeServerUrl(opts.fallbackOrigin);
    if (fallback) servers.push(fallback);
  }

  // Security Schemes (nunca copia valores literais; apenas metadados de headers)
  const authSchemes: DetectedAuthScheme[] = [];
  const rawSchemes =
    format === 'openapi3'
      ? isPlainObject(doc.components) && isPlainObject(doc.components.securitySchemes)
        ? doc.components.securitySchemes
        : {}
      : isPlainObject(doc.securityDefinitions)
        ? doc.securityDefinitions
        : {};

  for (const [key, rawScheme] of Object.entries(rawSchemes)) {
    let scheme: unknown;
    try {
      scheme = derefObject(doc, rawScheme);
    } catch {
      warnings.push(`Esquema de autenticação "${key}" usa $ref externo (ignorado).`);
      continue;
    }
    if (!isPlainObject(scheme)) continue;
    const type = String(scheme.type ?? '').toLowerCase();
    if (type === 'http') {
      const httpScheme = String(scheme.scheme ?? '').toLowerCase();
      if (httpScheme === 'bearer') {
        authSchemes.push({ key, scheme: 'bearer', headerName: 'Authorization', prefix: 'Bearer ', label: `${key} (Bearer)` });
      } else if (httpScheme === 'basic') {
        authSchemes.push({ key, scheme: 'basic', headerName: 'Authorization', prefix: 'Basic ', label: `${key} (Basic)` });
      } else {
        authSchemes.push({ key, scheme: 'other', headerName: 'Authorization', label: `${key} (${httpScheme || 'http'})` });
      }
    } else if (type === 'basic') {
      authSchemes.push({ key, scheme: 'basic', headerName: 'Authorization', prefix: 'Basic ', label: `${key} (Basic)` });
    } else if (type === 'apikey') {
      const loc = String(scheme.in ?? '').toLowerCase();
      const name = typeof scheme.name === 'string' ? scheme.name.trim() : '';
      if (loc === 'header' && name) {
        authSchemes.push({ key, scheme: 'apiKey', headerName: name, label: `${key} (Header ${name})` });
      } else if (loc === 'query') {
        authSchemes.push({
          key,
          scheme: 'apiKey',
          label: `${key} (API Key em query)`,
          warning: `Autenticação "${key}" usa API Key em query ("${name}"); por segurança (RN-EVO-071), segredos não devem ir na URL.`,
        });
        warnings.push(`Esquema "${key}" usa API Key em query; prefira autenticação por header quando possível.`);
      } else {
        authSchemes.push({ key, scheme: 'other', label: `${key} (${loc || 'apiKey'})` });
      }
    } else if (type === 'oauth2' || type === 'openidconnect') {
      authSchemes.push({
        key,
        scheme: 'oauth2',
        headerName: 'Authorization',
        prefix: 'Bearer ',
        label: `${key} (OAuth2 — configure token manualmente)`,
        warning: 'OAuth2 detectado: o Plugway não troca tokens automaticamente na importação; configure o header Authorization manualmente.',
      });
    }
  }

  // Operações em paths
  const pathsObj = isPlainObject(doc.paths) ? doc.paths : {};
  const operations: ImportedOperationPreview[] = [];
  const usedSlugs = new Set<string>();
  let totalFound = 0;
  let truncated = false;

  for (const [rawPath, rawPathItem] of Object.entries(pathsObj)) {
    if (!rawPath.startsWith('/')) continue;
    let pathItem: unknown;
    try {
      pathItem = derefObject(doc, rawPathItem);
    } catch (err) {
      warnings.push(`Path "${rawPath}" ignorado: ${(err as Error).message}`);
      continue;
    }
    if (!isPlainObject(pathItem)) continue;

    const pathLevelParams = Array.isArray(pathItem.parameters) ? pathItem.parameters : [];

    for (const [rawMethod, rawOp] of Object.entries(pathItem)) {
      const upper = rawMethod.toUpperCase();
      if (!(HTTP_METHODS as readonly string[]).includes(upper)) continue;
      if (!isPlainObject(rawOp)) continue;

      totalFound++;

      const method = upper as HttpMethod;
      const opWarnings: string[] = [];
      let compatible = true;
      let incompatibleReason: string | undefined;

      const opId = typeof rawOp.operationId === 'string' && rawOp.operationId.trim() ? rawOp.operationId.trim() : '';
      const summary = typeof rawOp.summary === 'string' && rawOp.summary.trim() ? rawOp.summary.trim().slice(0, 80) : '';
      const opDesc = sanitizeDescription(rawOp.description || rawOp.summary, 600);
      const name = (summary || opId || `${method} ${rawPath}`).slice(0, 80);
      const tags = Array.isArray(rawOp.tags)
        ? rawOp.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0).map((t) => t.trim())
        : [];

      const slugBase = opId || `${method.toLowerCase()}-${rawPath.replace(/\{([^}]+)\}/g, '$1')}`;
      const slug = uniqueSlug(slugBase, usedSlugs);

      // Parâmetros (path-level + operation-level; operação sobrescreve path-level por in+name)
      const opParams = Array.isArray(rawOp.parameters) ? rawOp.parameters : [];
      const mergedParams = new Map<string, Record<string, unknown>>();
      for (const rawP of [...pathLevelParams, ...opParams]) {
        try {
          const p = derefObject(doc, rawP);
          if (!isPlainObject(p) || typeof p.name !== 'string' || typeof p.in !== 'string') continue;
          mergedParams.set(`${p.in}:${p.name}`, p);
        } catch (err) {
          if (err instanceof SpecImportError) throw err;
          compatible = false;
          incompatibleReason = (err as Error).message;
        }
      }

      const urlParams: UrlParamMapping[] = [];
      const suggestedHeaders: { name: string; secret: boolean; description?: string }[] = [];
      let inputSchema: Record<string, unknown> | null = null;
      let outputSchema: Record<string, unknown> | null = null;

      for (const p of mergedParams.values()) {
        const loc = String(p.in).toLowerCase();
        const pName = String(p.name).trim();
        if (!pName) continue;
        if (loc === 'path' || loc === 'query') {
          let pSchema: Record<string, unknown> | null = null;
          try {
            pSchema = isPlainObject(p.schema) ? normalizeSchema(doc, p.schema) : null;
          } catch (err) {
            if (err instanceof SpecImportError) throw err;
            compatible = false;
            incompatibleReason = (err as Error).message;
          }
          const validParamName = /^[A-Za-z0-9_.\-\[\]]+$/.test(pName);
          if (!validParamName) {
            opWarnings.push(`Parâmetro "${pName}" possui caracteres fora do padrão e foi ignorado.`);
            continue;
          }
          const isArrayParam =
            loc === 'query' &&
            (pSchema?.type === 'array' || p.type === 'array' || pName.endsWith('[]'));
          const itemSchema = isArrayParam && isPlainObject(pSchema?.items) ? pSchema.items : isArrayParam && isPlainObject(p.items) ? p.items : null;
          urlParams.push({
            name: pName,
            in: loc,
            sourceKey: '',
            type: mapParamType(itemSchema ?? pSchema, itemSchema?.type ?? p.type),
            multiple: isArrayParam,
            description: sanitizeDescription(p.description, 300),
            required: loc === 'path' ? true : Boolean(p.required),
            defaultValue:
              pSchema?.default !== undefined && (typeof pSchema.default === 'string' || typeof pSchema.default === 'number' || typeof pSchema.default === 'boolean')
                ? String(pSchema.default)
                : p.default !== undefined && (typeof p.default === 'string' || typeof p.default === 'number' || typeof p.default === 'boolean')
                  ? String(p.default)
                  : '',
          });
        } else if (loc === 'header') {
          if (/^[A-Za-z0-9-]{1,100}$/.test(pName) && !/^(accept|content-type|host|content-length)$/i.test(pName)) {
            suggestedHeaders.push({
              name: pName,
              secret: /auth|token|key|secret|cookie/i.test(pName),
              description: sanitizeDescription(p.description, 160),
            });
          }
        } else if (loc === 'body' && format === 'swagger2' && method !== 'GET') {
          try {
            inputSchema = fitSchemaLimit(normalizeSchema(doc, p.schema), opWarnings, 'inputSchema');
          } catch (err) {
            if (err instanceof SpecImportError) throw err;
            compatible = false;
            incompatibleReason = (err as Error).message;
          }
        } else if (loc === 'formdata') {
          compatible = false;
          incompatibleReason = 'Parâmetros formData/multipart não são suportados no executor JSON REST.';
        }
      }

      // Garante que placeholders {param} do path existam em urlParams mesmo se a spec omitiu
      for (const m of rawPath.matchAll(/\{([A-Za-z0-9_.\-]+)\}/g)) {
        const ph = m[1];
        if (!urlParams.some((u) => u.in === 'path' && u.name === ph)) {
          urlParams.push({
            name: ph,
            in: 'path',
            sourceKey: '',
            type: 'string',
            multiple: false,
            description: '',
            required: true,
            defaultValue: '',
          });
        }
      }

      const normalizedUrlParams = normalizeUrlParams(urlParams);
      urlParams.length = 0;
      urlParams.push(...normalizedUrlParams);

      // Request body (OpenAPI 3)
      if (format === 'openapi3' && rawOp.requestBody && method !== 'GET') {
        try {
          const rb = derefObject(doc, rawOp.requestBody);
          if (isPlainObject(rb) && isPlainObject(rb.content)) {
            const mediaKeys = Object.keys(rb.content);
            const jsonKey = mediaKeys.find((k) => /^application\/([a-z0-9.+-]+\+)?json/i.test(k)) ?? mediaKeys.find((k) => k === '*/*');
            if (jsonKey) {
              const media = rb.content[jsonKey];
              if (isPlainObject(media)) {
                if (isPlainObject(media.schema)) {
                  inputSchema = fitSchemaLimit(normalizeSchema(doc, media.schema), opWarnings, 'inputSchema');
                } else if (media.example !== undefined) {
                  inputSchema = fitSchemaLimit(inferSchemaFromSample(media.example), opWarnings, 'inputSchema');
                  opWarnings.push('inputSchema inferido a partir de exemplo (revise campos obrigatórios).');
                }
              }
            } else if (mediaKeys.length > 0) {
              compatible = false;
              incompatibleReason = `Media type não suportado no corpo: ${mediaKeys.join(', ')} (apenas JSON é suportado).`;
            }
          }
        } catch (err) {
          if (err instanceof SpecImportError) throw err;
          compatible = false;
          incompatibleReason = (err as Error).message;
        }
      }

      // Response body (2xx)
      if (isPlainObject(rawOp.responses)) {
        const respCode =
          ['200', '201', '202', '203', '206'].find((c) => c in (rawOp.responses as Record<string, unknown>)) ??
          Object.keys(rawOp.responses).find((c) => /^2\d\d$/.test(c));
        if (respCode) {
          try {
            const resp = derefObject(doc, rawOp.responses[respCode]);
            if (isPlainObject(resp)) {
              if (format === 'openapi3' && isPlainObject(resp.content)) {
                const mediaKeys = Object.keys(resp.content);
                const jsonKey = mediaKeys.find((k) => /^application\/([a-z0-9.+-]+\+)?json/i.test(k)) ?? mediaKeys.find((k) => k === '*/*');
                if (jsonKey && isPlainObject(resp.content[jsonKey])) {
                  const media = resp.content[jsonKey] as Record<string, unknown>;
                  if (isPlainObject(media.schema)) {
                    outputSchema = fitSchemaLimit(normalizeSchema(doc, media.schema), opWarnings, 'outputSchema');
                  } else if (media.example !== undefined) {
                    outputSchema = fitSchemaLimit(inferSchemaFromSample(media.example), opWarnings, 'outputSchema');
                  }
                }
              } else if (format === 'swagger2' && isPlainObject(resp.schema)) {
                outputSchema = fitSchemaLimit(normalizeSchema(doc, resp.schema), opWarnings, 'outputSchema');
              }
            }
          } catch (err) {
            if (err instanceof SpecImportError) throw err;
            opWarnings.push(`outputSchema ignorado: ${(err as Error).message}`);
          }
        }
      }

      if (rawOp.deprecated === true) opWarnings.push('Operação marcada como deprecated na especificação.');

      operations.push({
        key: `${method}:${rawPath}`,
        slug,
        name,
        description: opDesc,
        method,
        path: rawPath,
        tags,
        urlParams,
        suggestedHeaders,
        inputSchema,
        outputSchema,
        compatible,
        ...(incompatibleReason ? { incompatibleReason } : {}),
        warnings: opWarnings,
      });
    }
  }

  void totalFound;
  const compatibleCount = operations.filter((o) => o.compatible).length;
  return {
    detectedFormat: format,
    detectedFramework,
    specUrl: opts.specUrl ?? null,
    serviceSuggestion: {
      name: title,
      slug: toPlugwaySlug(title, 'api-service'),
      description,
      baseUrl: servers[0] ?? '',
      docsUrl: opts.docsUrl ?? opts.specUrl ?? null,
      sourceFormat: looksScribe ? 'scribe' : format,
    },
    servers,
    authSchemes,
    operations,
    warnings,
    summary: {
      total: operations.length,
      compatible: compatibleCount,
      incompatible: operations.length - compatibleCount,
      truncated,
    },
  };
}

// ------------------------------------------------------------------ Parser Postman Collection v2.x (inclui Knuckles Scribe)

function extractPostmanAuth(auth: unknown, out: DetectedAuthScheme[], seen: Set<string>) {
  if (!isPlainObject(auth) || typeof auth.type !== 'string') return;
  const type = auth.type.toLowerCase();
  if (type === 'bearer' && !seen.has('bearer')) {
    seen.add('bearer');
    out.push({ key: 'bearer', scheme: 'bearer', headerName: 'Authorization', prefix: 'Bearer ', label: 'Bearer Token (Authorization)' });
  } else if (type === 'basic' && !seen.has('basic')) {
    seen.add('basic');
    out.push({ key: 'basic', scheme: 'basic', headerName: 'Authorization', prefix: 'Basic ', label: 'Basic Auth (Authorization)' });
  } else if (type === 'apikey' && Array.isArray(auth.apikey)) {
    const keyEntry = auth.apikey.find((x) => isPlainObject(x) && x.key === 'key');
    const inEntry = auth.apikey.find((x) => isPlainObject(x) && x.key === 'in');
    const headerName = isPlainObject(keyEntry) && typeof keyEntry.value === 'string' ? keyEntry.value.trim() : 'X-API-Key';
    const loc = isPlainObject(inEntry) && typeof inEntry.value === 'string' ? inEntry.value.toLowerCase() : 'header';
    if (loc === 'header' && !seen.has(`apikey:${headerName}`)) {
      seen.add(`apikey:${headerName}`);
      out.push({ key: headerName, scheme: 'apiKey', headerName, label: `API Key (${headerName})` });
    }
  }
}

function parsePostmanUrl(rawUrl: unknown, variables: Map<string, string>, fallbackOrigin?: string): { baseUrl: string | null; path: string; urlParams: UrlParamMapping[] } {
  const urlParams: UrlParamMapping[] = [];
  let raw = '';
  if (typeof rawUrl === 'string') {
    raw = rawUrl.trim();
  } else if (isPlainObject(rawUrl)) {
    if (typeof rawUrl.raw === 'string') raw = rawUrl.raw.trim();
    if (Array.isArray(rawUrl.query)) {
      for (const q of rawUrl.query) {
        if (!isPlainObject(q) || typeof q.key !== 'string' || !q.key.trim()) continue;
        if (q.disabled === true) continue;
        const name = q.key.trim();
        if (!/^[A-Za-z0-9_.\-\[\]]+$/.test(name)) continue;
        urlParams.push({
          name,
          in: 'query',
          sourceKey: '',
          type: 'string',
          multiple: name.endsWith('[]'),
          description: sanitizeDescription(q.description, 300),
          required: false,
          defaultValue: '',
        });
      }
    }
    if (Array.isArray(rawUrl.variable)) {
      for (const v of rawUrl.variable) {
        if (!isPlainObject(v) || typeof v.key !== 'string' || !v.key.trim()) continue;
        const name = v.key.trim();
        if (!/^[A-Za-z0-9_.\-]+$/.test(name)) continue;
        urlParams.push({
          name,
          in: 'path',
          sourceKey: '',
          type: 'string',
          multiple: false,
          description: sanitizeDescription(v.description, 300),
          required: true,
          defaultValue: '',
        });
      }
    }
    if (!raw && Array.isArray(rawUrl.path)) {
      const hostPart = Array.isArray(rawUrl.host) ? rawUrl.host.join('.') : typeof rawUrl.host === 'string' ? rawUrl.host : '';
      const proto = typeof rawUrl.protocol === 'string' ? rawUrl.protocol : 'https';
      const pathPart = '/' + rawUrl.path.filter((p): p is string => typeof p === 'string').join('/');
      raw = hostPart ? `${proto}://${hostPart}${pathPart}` : pathPart;
    }
  }

  // Remove query string da string raw (já tratamos query params estruturados ou abaixo)
  const [rawWithoutQuery, qs] = raw.split('?');
  if (qs && !urlParams.some((u) => u.in === 'query')) {
    for (const pair of qs.split('&')) {
      const [k] = pair.split('=');
      const name = decodeURIComponent(k ?? '').trim();
      if (name && /^[A-Za-z0-9_.\-\[\]]+$/.test(name)) {
        urlParams.push({ name, in: 'query', sourceKey: '', type: 'string', multiple: name.endsWith('[]'), description: '', required: false, defaultValue: '' });
      }
    }
  }

  // Converte :param (padrão Postman) em {param} preservando prefixo de path em {{baseUrl}}
  let baseUrl: string | null = null;
  let pathPart = rawWithoutQuery;
  const varPrefixMatch = rawWithoutQuery.match(/^\{\{([^}]+)\}\}(.*)$/);
  if (varPrefixMatch) {
    const varName = varPrefixMatch[1].trim();
    const rest = varPrefixMatch[2] || '/';
    const resolvedBase = variables.get(varName);
    if (resolvedBase) {
      baseUrl = safeServerUrl(resolvedBase, fallbackOrigin);
      pathPart = rest;
    } else {
      pathPart = rest;
      if (fallbackOrigin) baseUrl = safeServerUrl(fallbackOrigin);
    }
  } else {
    let withoutQuery = rawWithoutQuery;
    for (const [k, v] of variables.entries()) {
      withoutQuery = withoutQuery.replaceAll(`{{${k}}}`, v);
    }
    const schemeIdx = withoutQuery.indexOf('://');
    if (schemeIdx > 0) {
      const matchedBase = [...variables.values()].find((v) => withoutQuery.startsWith(v + '/') || withoutQuery === v);
      if (matchedBase) {
        baseUrl = safeServerUrl(matchedBase, fallbackOrigin);
        pathPart = withoutQuery.slice(matchedBase.length) || '/';
      } else {
        const slashIdx = withoutQuery.indexOf('/', schemeIdx + 3);
        const originPart = slashIdx >= 0 ? withoutQuery.slice(0, slashIdx) : withoutQuery;
        pathPart = slashIdx >= 0 ? withoutQuery.slice(slashIdx) : '/';
        baseUrl = safeServerUrl(originPart, fallbackOrigin);
      }
    } else if (withoutQuery.startsWith('/') && fallbackOrigin) {
      baseUrl = safeServerUrl(fallbackOrigin);
      pathPart = withoutQuery;
    }
  }

  if (!pathPart.startsWith('/')) pathPart = `/${pathPart}`;
  // Converte segmentos :param em {param}
  pathPart = pathPart.replace(/\/:([A-Za-z0-9_.\-]+)/g, '/{$1}');
  // Garante path params presentes em urlParams
  for (const m of pathPart.matchAll(/\{([A-Za-z0-9_.\-]+)\}/g)) {
    const ph = m[1];
    if (!urlParams.some((u) => u.in === 'path' && u.name === ph)) {
      urlParams.push({ name: ph, in: 'path', sourceKey: '', type: 'string', multiple: false, description: '', required: true, defaultValue: '' });
    }
  }

  return { baseUrl, path: pathPart, urlParams: normalizeUrlParams(urlParams) };
}

function parsePostmanCollection(
  doc: Record<string, unknown>,
  opts: { fallbackOrigin?: string; docsUrl?: string; detectedFramework?: string; specUrl?: string },
): ApiImportPreview {
  const warnings: string[] = [];
  const info = isPlainObject(doc.info) ? doc.info : {};
  const title = typeof info.name === 'string' && info.name.trim() ? info.name.trim().slice(0, 80) : 'Coleção Postman';
  const description = sanitizeDescription(info.description, 1000);
  const looksScribe =
    Boolean(opts.detectedFramework?.toLowerCase().includes('scribe')) ||
    (typeof opts.specUrl === 'string' && /docs\.postman|scribe/i.test(opts.specUrl)) ||
    /knuckles|scribe/i.test(`${title} ${description}`);

  // Variáveis de baseUrl da collection (nunca usa variáveis que pareçam segredo!)
  const variables = new Map<string, string>();
  if (Array.isArray(doc.variable)) {
    for (const v of doc.variable) {
      if (!isPlainObject(v) || typeof v.key !== 'string' || typeof v.value !== 'string') continue;
      if (/^(base_?url|url|host|api_?url)$/i.test(v.key.trim()) && /^https?:\/\//i.test(v.value.trim())) {
        variables.set(v.key.trim(), v.value.trim().replace(/\/+$/, ''));
      }
    }
  }

  const authSchemes: DetectedAuthScheme[] = [];
  const seenAuth = new Set<string>();
  extractPostmanAuth(doc.auth, authSchemes, seenAuth);

  const servers: string[] = [];
  for (const v of variables.values()) {
    const safe = safeServerUrl(v, opts.fallbackOrigin);
    if (safe && !servers.includes(safe)) servers.push(safe);
  }

  const operations: ImportedOperationPreview[] = [];
  const usedSlugs = new Set<string>();
  let totalFound = 0;
  let truncated = false;

  function walkItems(items: unknown[], folderTags: string[]) {
    for (const item of items) {
      if (!isPlainObject(item)) continue;
      if (Array.isArray(item.item)) {
        const folderName = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : '';
        walkItems(item.item, folderName ? [...folderTags, folderName] : folderTags);
        continue;
      }
      if (!isPlainObject(item.request)) continue;
      const req = item.request;
      const upper = typeof req.method === 'string' ? req.method.toUpperCase() : 'GET';
      if (!(HTTP_METHODS as readonly string[]).includes(upper)) continue;

      totalFound++;

      const method = upper as HttpMethod;
      const opWarnings: string[] = [];
      let compatible = true;
      let incompatibleReason: string | undefined;

      extractPostmanAuth(req.auth, authSchemes, seenAuth);
      const { baseUrl, path: epPath, urlParams } = parsePostmanUrl(req.url, variables, opts.fallbackOrigin);
      if (baseUrl && !servers.includes(baseUrl)) servers.push(baseUrl);

      const rawName = typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 80) : `${method} ${epPath}`;
      const opDesc = sanitizeDescription(req.description || item.description, 600);
      const slug = uniqueSlug(rawName || `${method.toLowerCase()}-${epPath}`, usedSlugs);

      const suggestedHeaders: { name: string; secret: boolean; description?: string }[] = [];
      if (Array.isArray(req.header)) {
        for (const h of req.header) {
          if (!isPlainObject(h) || typeof h.key !== 'string' || h.disabled === true) continue;
          const hName = h.key.trim();
          if (!/^[A-Za-z0-9-]{1,100}$/.test(hName) || /^(accept|content-type|host|content-length)$/i.test(hName)) continue;
          suggestedHeaders.push({
            name: hName,
            secret: /auth|token|key|secret|cookie/i.test(hName),
            description: sanitizeDescription(h.description, 160),
          });
        }
      }

      let inputSchema: Record<string, unknown> | null = null;
      if (isPlainObject(req.body) && method !== 'GET') {
        const mode = String(req.body.mode ?? '').toLowerCase();
        if (mode === 'raw' && typeof req.body.raw === 'string' && req.body.raw.trim()) {
          try {
            const sample = JSON.parse(req.body.raw);
            inputSchema = fitSchemaLimit(inferSchemaFromSample(sample), opWarnings, 'inputSchema');
            if (inputSchema) opWarnings.push('inputSchema inferido do corpo de exemplo da coleção (revise campos obrigatórios).');
          } catch {
            opWarnings.push('Corpo raw não é JSON válido; configure inputSchema manualmente.');
          }
        } else if (mode === 'formdata' || mode === 'file') {
          compatible = false;
          incompatibleReason = `Modo de corpo "${mode}" não é suportado no executor JSON REST.`;
        }
      }

      let outputSchema: Record<string, unknown> | null = null;
      if (Array.isArray(item.response)) {
        const okResp = item.response.find(
          (r) => isPlainObject(r) && typeof r.code === 'number' && r.code >= 200 && r.code < 300 && typeof r.body === 'string',
        );
        if (isPlainObject(okResp) && typeof okResp.body === 'string' && okResp.body.trim()) {
          try {
            outputSchema = fitSchemaLimit(inferSchemaFromSample(JSON.parse(okResp.body)), opWarnings, 'outputSchema');
          } catch {
            // resposta não-JSON
          }
        }
      }

      operations.push({
        key: `${method}:${epPath}:${operations.length}`,
        slug,
        name: rawName,
        description: opDesc,
        method,
        path: epPath,
        tags: folderTags,
        urlParams,
        suggestedHeaders,
        inputSchema,
        outputSchema,
        compatible,
        ...(incompatibleReason ? { incompatibleReason } : {}),
        warnings: opWarnings,
      });
    }
  }

  walkItems(Array.isArray(doc.item) ? doc.item : [], []);

  if (!servers.length && opts.fallbackOrigin) {
    const safe = safeServerUrl(opts.fallbackOrigin);
    if (safe) servers.push(safe);
  }
  void totalFound;
  const compatibleCount = operations.filter((o) => o.compatible).length;
  return {
    detectedFormat: 'postman',
    detectedFramework: opts.detectedFramework ?? (looksScribe ? 'Knuckles Scribe (Postman)' : 'Postman Collection v2'),
    specUrl: opts.specUrl ?? null,
    serviceSuggestion: {
      name: title,
      slug: toPlugwaySlug(title, 'api-service'),
      description,
      baseUrl: servers[0] ?? '',
      docsUrl: opts.docsUrl ?? opts.specUrl ?? null,
      sourceFormat: looksScribe ? 'scribe' : 'postman',
    },
    servers,
    authSchemes,
    operations,
    warnings,
    summary: {
      total: operations.length,
      compatible: compatibleCount,
      incompatible: operations.length - compatibleCount,
      truncated,
    },
  };
}

/** Ponto de entrada puro (sem rede): interpreta OpenAPI 3.x, Swagger 2.0 ou Postman Collection v2.x (JSON ou YAML). */
export function parseApiSpec(
  rawContent: string,
  opts: { fallbackOrigin?: string; docsUrl?: string; detectedFramework?: string; specUrl?: string } = {},
): ApiImportPreview {
  const doc = parseRawSpecDocument(rawContent);
  const format = detectSpecFormat(doc);
  if (!format) {
    throw new SpecImportError(
      'SPEC_UNSUPPORTED',
      'Formato não reconhecido. Envie uma especificação OpenAPI 3.x, Swagger 2.0 (JSON/YAML) ou Postman Collection v2.x.',
    );
  }
  if (format === 'postman') return parsePostmanCollection(doc, opts);
  return parseOpenApiOrSwagger(doc, format, opts);
}
