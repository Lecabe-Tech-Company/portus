import { performance } from 'node:perf_hooks';
import { NetworkPolicyError, parsePublicUrl } from './net';
import {
  MAX_SPEC_BYTES,
  SpecImportError,
  parseApiSpec,
  type ApiImportPreview,
} from './openapi-import';
import { assertRedirectOrigin, isSensitiveHeader, pinnedHttpRequest } from './pinned-http';
import { abortable } from './rest-safety';

const DISCOVERY_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;
const MAX_TOTAL_FETCHES = 14;
const HEADER_NAME_RE = /^[A-Za-z0-9-]{1,100}$/;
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

export interface ApiDiscoveryOptions {
  /** Cabeçalhos opcionais enviados apenas na mesma origem da URL informada (ex.: docs protegidos). */
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export interface ApiDiscoveryResult {
  preview: ApiImportPreview;
  specUrl: string;
  probedCount: number;
}

interface FetchedResource {
  url: URL;
  status: number;
  ok: boolean;
  contentType: string;
  text: string;
}

interface CandidateRef {
  url: URL;
  frameworkHint?: string;
  priority: number;
}

function sanitizeDiscoveryHeaders(raw?: Record<string, string>): { headers: Record<string, string>; sensitive: boolean } {
  const headers: Record<string, string> = {
    Accept: 'application/json, application/yaml, text/yaml, text/html;q=0.9, */*;q=0.5',
    'User-Agent': 'Plugway-API-Importer/1.0',
  };
  let sensitive = false;
  if (!raw || typeof raw !== 'object') return { headers, sensitive };

  let count = 0;
  for (const [rawName, rawVal] of Object.entries(raw)) {
    const name = rawName.trim();
    if (!name || !HEADER_NAME_RE.test(name)) continue;
    const lower = name.toLowerCase();
    if (BLOCKED_HEADERS.has(lower)) continue;
    if (typeof rawVal !== 'string' || !rawVal.length) continue;
    if (Buffer.byteLength(rawVal) > 4096 || /[\u0000-\u001f\u007f]/.test(rawVal)) {
      throw new SpecImportError('HEADER_INVALID', 'Cabeçalho de descoberta inválido.');
    }
    if (++count > 10) {
      throw new SpecImportError('HEADER_LIMIT', 'Limite máximo de 10 cabeçalhos na descoberta.');
    }
    headers[name] = rawVal;
    if (isSensitiveHeader(name)) sensitive = true;
  }
  return { headers, sensitive };
}

async function readBoundedText(res: Response, maxBytes: number, signal: AbortSignal): Promise<string | null> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await abortable(reader.read(), signal);
      if (done) break;
      if (!value) continue;
      if (total + value.byteLength > maxBytes) {
        void reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
      total += value.byteLength;
    }
    signal.throwIfAborted();
    return Buffer.concat(chunks).toString('utf8');
  } catch (error) {
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

async function fetchSameOrigin(
  targetUrl: URL,
  baseOrigin: string,
  headers: Record<string, string>,
  sensitive: boolean,
  signal: AbortSignal,
): Promise<FetchedResource | null> {
  if (targetUrl.origin !== baseOrigin) return null;
  let currentUrl = parsePublicUrl(targetUrl.toString());

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    signal.throwIfAborted();
    const res = await pinnedHttpRequest(currentUrl, {
      method: 'GET',
      headers,
      signal,
      sensitive,
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      void res.body?.cancel().catch(() => undefined);
      if (!location) return null;
      if (hop === MAX_REDIRECTS) {
        throw new NetworkPolicyError('REDIRECT_LIMIT', 'Limite de redirecionamentos atingido na descoberta');
      }
      if (/[\\\u0000-\u0020\u007f]/.test(location) || location.includes('#')) {
        throw new NetworkPolicyError('URL_INVALID', 'Localização de redirecionamento inválida');
      }
      const nextUrl = parsePublicUrl(new URL(location, currentUrl).toString());
      assertRedirectOrigin(currentUrl, nextUrl);
      currentUrl = nextUrl;
      continue;
    }

    const text = await readBoundedText(res, MAX_SPEC_BYTES, signal);
    if (text === null) {
      throw new SpecImportError(
        'SPEC_TOO_LARGE',
        `O documento retornado por ${currentUrl.pathname} excede o limite de ${(MAX_SPEC_BYTES / 1024 / 1024).toFixed(1)} MiB.`,
      );
    }
    return {
      url: currentUrl,
      status: res.status,
      ok: res.ok,
      contentType: (res.headers.get('content-type') ?? '').toLowerCase(),
      text,
    };
  }
  return null;
}

/** Extrai um objeto JSON balanceado a partir de uma posição `{` (sem executar JS). */
function extractBalancedJsonObject(source: string, openBraceIdx: number): string | null {
  if (source[openBraceIdx] !== '{') return null;
  let depth = 0;
  let quote: '"' | "'" | null = null;
  let escaped = false;
  const maxEnd = Math.min(source.length, openBraceIdx + MAX_SPEC_BYTES);

  for (let i = openBraceIdx; i < maxEnd; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(openBraceIdx, i + 1);
    }
  }
  return null;
}

function tryExtractInlineJsonSpec(source: string, keys: string[]): string | null {
  for (const key of keys) {
    const re = new RegExp(`(?:["']?${key}["']?\\s*[:=]\\s*)\\{`, 'g');
    let match: RegExpExecArray | null;
    while ((match = re.exec(source)) !== null) {
      const braceIdx = match.index + match[0].length - 1;
      const candidate = extractBalancedJsonObject(source, braceIdx);
      if (!candidate) continue;
      if (/"(?:openapi|swagger|paths|info)"\s*:/.test(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

function unescapeHtmlAttr(val: string): string {
  return val
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .trim();
}

function tryResolveSameOrigin(rawRef: string, pageUrl: URL, baseOrigin: string): { url: URL | null; crossOrigin: boolean } {
  const cleaned = unescapeHtmlAttr(rawRef);
  if (!cleaned || /^(?:javascript|mailto|data|#):/i.test(cleaned)) return { url: null, crossOrigin: false };
  try {
    const resolved = new URL(cleaned, pageUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return { url: null, crossOrigin: false };
    if (resolved.origin !== baseOrigin) return { url: null, crossOrigin: true };
    resolved.hash = '';
    return { url: resolved, crossOrigin: false };
  } catch {
    return { url: null, crossOrigin: false };
  }
}

interface HtmlInspection {
  frameworkHint?: string;
  candidates: CandidateRef[];
  initScripts: URL[];
  inlineJsonSpec: string | null;
  skippedCrossOrigin: boolean;
}

/** Inspeciona HTML de portais de documentação (Swagger UI, Knuckles Scribe, Redoc, Scalar, RapiDoc, Stoplight) sem executar JS. */
function inspectDocsHtml(html: string, pageUrl: URL, baseOrigin: string): HtmlInspection {
  const candidates: CandidateRef[] = [];
  const initScripts: URL[] = [];
  const seen = new Set<string>();
  let skippedCrossOrigin = false;

  const addCandidate = (rawRef: string, priority: number, frameworkHint?: string) => {
    const { url, crossOrigin } = tryResolveSameOrigin(rawRef, pageUrl, baseOrigin);
    if (crossOrigin) {
      skippedCrossOrigin = true;
      return;
    }
    if (!url) return;
    const key = url.toString();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ url, priority, frameworkHint });
  };

  let frameworkHint: string | undefined;
  const lowerHtml = html.toLowerCase();

  // 1. Detectar framework dominante na página
  const isScribe =
    /knuckles|scribe/i.test(html) &&
    (/(?:docs\.openapi|docs\.postman|openapi\.yaml|collection\.json)/i.test(html) || /theme-default|tryItOut/i.test(html));
  const isSwaggerUi = /swagger-ui|swaggeruibundle/i.test(html);
  const isRedoc = /<redoc\b|redoc\.init\s*\(/i.test(html);
  const isScalar = /@scalar\/api-reference|scalar-api-reference|id=["']api-reference["']/i.test(html);
  const isRapiDoc = /<rapi-doc\b/i.test(html);
  const isStoplight = /<elements-api\b|@stoplight\/elements/i.test(html);

  if (isScribe) frameworkHint = 'Knuckles Scribe';
  else if (isSwaggerUi) frameworkHint = 'Swagger UI';
  else if (isRedoc) frameworkHint = 'Redoc';
  else if (isScalar) frameworkHint = 'Scalar';
  else if (isRapiDoc) frameworkHint = 'RapiDoc';
  else if (isStoplight) frameworkHint = 'Stoplight Elements';

  // 2. Tags específicas de frameworks de docs
  // Redoc & RapiDoc: spec-url="..."
  for (const m of html.matchAll(/<(?:redoc|rapi-doc)\b[^>]*?\bspec-url\s*=\s*["']([^"']+)["']/gi)) {
    addCandidate(m[1], 10, isRapiDoc ? 'RapiDoc' : 'Redoc');
  }
  // Redoc.init('...')
  for (const m of html.matchAll(/Redoc\.init\s*\(\s*["']([^"']+)["']/gi)) {
    addCandidate(m[1], 10, 'Redoc');
  }
  // Stoplight Elements: apiDescriptionUrl="..."
  for (const m of html.matchAll(/\bapiDescriptionUrl\s*=\s*["']([^"']+)["']/gi)) {
    addCandidate(m[1], 10, 'Stoplight Elements');
  }
  // Scalar: data-url="..." e data-configuration='...'
  for (const m of html.matchAll(/<script\b[^>]*\bdata-url\s*=\s*["']([^"']+)["']/gi)) {
    addCandidate(m[1], 10, 'Scalar');
  }
  for (const m of html.matchAll(/\bdata-configuration\s*=\s*["']([^"']+)["']/gi)) {
    try {
      const cfg = JSON.parse(unescapeHtmlAttr(m[1])) as Record<string, unknown>;
      const specUrl =
        typeof cfg.url === 'string'
          ? cfg.url
          : typeof (cfg.spec as Record<string, unknown> | undefined)?.url === 'string'
            ? String((cfg.spec as Record<string, unknown>).url)
            : null;
      if (specUrl) addCandidate(specUrl, 10, 'Scalar');
    } catch {
      // ignora configuração inválida
    }
  }

  // 3. Swagger UI config inline: url: '...', configUrl: '...', urls: [{ url: '...' }], swaggerUrl
  if (isSwaggerUi || lowerHtml.includes('openapi') || lowerHtml.includes('swagger')) {
    for (const m of html.matchAll(/(?:["']?(?:url|swaggerUrl|openapiUrl|specUrl|spec_url)["']?\s*[:=]\s*)["']([^"'\s]+)["']/gi)) {
      const val = m[1];
      if (/\.(?:css|png|jpg|jpeg|svg|ico|woff2?|ttf)(?:\?|$)/i.test(val)) continue;
      if (/^https?:\/\/(?:cdn|unpkg|cdnjs|fonts)\./i.test(val)) continue;
      if (/(?:openapi|swagger|api-docs|docs|spec|schema|json|yaml|yml)/i.test(val)) {
        addCandidate(val, 15, frameworkHint ?? 'Swagger UI');
      }
    }
    // Swagger UI `configUrl` (ex.: Springdoc /v3/api-docs/swagger-config)
    for (const m of html.matchAll(/["']?configUrl["']?\s*[:=]\s*["']([^"'\s]+)["']/gi)) {
      addCandidate(m[1], 16, 'Swagger UI');
    }
  }

  // 4. Scripts de inicialização (NestJS / swagger-ui-express usam swagger-ui-init.js)
  for (const m of html.matchAll(/<script\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi)) {
    const src = m[1];
    if (/swagger-ui-init\.js|swagger-initializer\.js/i.test(src)) {
      const { url } = tryResolveSameOrigin(src, pageUrl, baseOrigin);
      if (url && !initScripts.some((s) => s.toString() === url.toString())) {
        initScripts.push(url);
      }
    }
  }

  // 5. Links <link rel="alternate"> e <a href="..."> (Knuckles Scribe, FastAPI, Django, Laravel, etc.)
  for (const m of html.matchAll(/<(?:a|link)\b[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    const href = m[1];
    if (/docs\.openapi|openapi\.(?:ya?ml|json)/i.test(href)) {
      addCandidate(href, isScribe ? 5 : 12, frameworkHint);
    } else if (/swagger\.(?:ya?ml|json)|api-docs(?:\.(?:ya?ml|json))?|docs-json|api-json|schema\.(?:ya?ml|json)/i.test(href)) {
      addCandidate(href, 14, frameworkHint);
    } else if (/docs\.postman|collection\.json|postman(?:\.json)?/i.test(href)) {
      // Postman fica após OpenAPI caso o portal (como Knuckles Scribe) ofereça ambos
      addCandidate(href, 25, isScribe ? 'Knuckles Scribe (Postman)' : frameworkHint);
    }
  }

  // 6. Spec JSON embutido diretamente no HTML (ex.: SwaggerUIBundle({ spec: { openapi: ... } }))
  const inlineJsonSpec = tryExtractInlineJsonSpec(html, ['swaggerDoc', 'spec']);

  candidates.sort((a, b) => a.priority - b.priority);
  return { frameworkHint, candidates, initScripts, inlineJsonSpec, skippedCrossOrigin };
}

/** Constrói lista ordenada de caminhos bem-conhecidos (OpenAPI, Swagger, Knuckles Scribe, NestJS, Springdoc, FastAPI, .NET). */
function buildWellKnownCandidates(pageUrl: URL, frameworkHint?: string): URL[] {
  const origin = pageUrl.origin;
  const pathname = pageUrl.pathname.replace(/\/+$/, '');
  const baseDir = pathname && !/\.[a-z0-9]+$/i.test(pathname) ? pathname : pathname.replace(/\/[^/]+$/, '');

  const scribeFirst = frameworkHint?.toLowerCase().includes('scribe');
  const relativeToDir = scribeFirst
    ? ['/openapi.yaml', '/openapi.json', '/collection.json']
    : ['/openapi.json', '/openapi.yaml', '/swagger.json'];

  const rootPaths = scribeFirst
    ? [
        '/docs.openapi',
        '/docs/openapi.yaml',
        '/docs.postman',
        '/docs/collection.json',
        '/openapi.json',
        '/openapi.yaml',
        '/api/openapi.json',
        '/swagger.json',
      ]
    : [
        '/openapi.json',
        '/openapi.yaml',
        '/docs.openapi',
        '/swagger.json',
        '/docs-json',
        '/api-json',
        '/v3/api-docs',
        '/swagger/v1/swagger.json',
        '/api/openapi.json',
        '/docs/openapi.yaml',
        '/docs/api.json',
        '/api-docs-json',
        '/docs.postman',
        '/v2/api-docs',
      ];

  const out: URL[] = [];
  const seen = new Set<string>();
  const pushPath = (p: string) => {
    try {
      const u = new URL(p, origin);
      const key = u.toString();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(u);
      }
    } catch {
      // ignora
    }
  };

  // Se o usuário colou ex. https://api.exemplo.com/docs ou /api/v1, tentar variantes no mesmo prefixo
  if (baseDir && baseDir !== '/') {
    if (pathname.endsWith('/docs')) {
      pushPath(`${pathname}.openapi`);
      pushPath(`${pathname}.json`);
      pushPath(`${pathname}-json`);
    }
    for (const rel of relativeToDir) pushPath(`${baseDir}${rel}`);
  }
  for (const p of rootPaths) pushPath(p);
  return out;
}

function tryParseWithHint(
  rawText: string,
  specUrl: string,
  docsUrl: string,
  fallbackOrigin: string,
  frameworkHint?: string,
): ApiImportPreview | null {
  try {
    return parseApiSpec(rawText, {
      fallbackOrigin,
      docsUrl,
      specUrl,
      detectedFramework: frameworkHint,
    });
  } catch (err) {
    // Erros de segurança / tamanho / ref externa devem propagar imediatamente e não ser engolidos como "não é spec"
    if (err instanceof SpecImportError && (err.code === 'EXTERNAL_REF_DENIED' || err.code === 'YAML_UNSAFE_TAG' || err.code === 'SPEC_TOO_LARGE')) {
      throw err;
    }
    return null;
  }
}

/** Verifica se um JSON retornado é um `swagger-config` do Springdoc/Swagger UI (`{ url, urls }`). */
function extractSwaggerConfigUrls(rawText: string, configUrl: URL, baseOrigin: string): URL[] {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
    const found: URL[] = [];
    if (typeof parsed.url === 'string') {
      const { url } = tryResolveSameOrigin(parsed.url, configUrl, baseOrigin);
      if (url) found.push(url);
    }
    if (Array.isArray(parsed.urls)) {
      for (const item of parsed.urls) {
        if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).url === 'string') {
          const { url } = tryResolveSameOrigin(String((item as Record<string, unknown>).url), configUrl, baseOrigin);
          if (url) found.push(url);
        }
      }
    }
    return found;
  } catch {
    return [];
  }
}

/**
 * Descobre e importa automaticamente especificações OpenAPI 3.x, Swagger 2.0, Knuckles Scribe,
 * Redoc, Scalar, RapiDoc, Stoplight ou Postman Collection v2 a partir de um link de API/documentação.
 *
 * Todas as requisições usam `pinnedHttpRequest` (anti-SSRF, DNS pinning, same-origin strict).
 */
export async function discoverApiSpecFromUrl(
  rawUrl: string,
  options: ApiDiscoveryOptions = {},
): Promise<ApiDiscoveryResult> {
  const started = performance.now();
  const timer = AbortSignal.timeout(DISCOVERY_TIMEOUT_MS);
  const signal = options.signal ? AbortSignal.any([timer, options.signal]) : timer;

  const checkDeadline = () => {
    if (performance.now() - started >= DISCOVERY_TIMEOUT_MS || signal.aborted) {
      throw new SpecImportError('DISCOVERY_TIMEOUT', 'Tempo limite atingido ao inspecionar o link da API.');
    }
  };

  let initialUrl: URL;
  try {
    initialUrl = parsePublicUrl(rawUrl.trim());
  } catch (err) {
    if (err instanceof NetworkPolicyError) throw err;
    throw new SpecImportError('URL_INVALID', 'Informe uma URL válida começando com https:// ou http://.');
  }

  const { headers, sensitive } = sanitizeDiscoveryHeaders(options.headers);
  const visited = new Set<string>();
  let probedCount = 0;

  const fetchOnce = async (target: URL, baseOrigin: string): Promise<FetchedResource | null> => {
    const key = target.toString();
    if (visited.has(key) || probedCount >= MAX_TOTAL_FETCHES) return null;
    visited.add(key);
    probedCount++;
    checkDeadline();
    return fetchSameOrigin(target, baseOrigin, headers, sensitive, signal);
  };

  // Passo 1: buscar URL fornecida pelo usuário
  let initialRes: FetchedResource | null = null;
  try {
    initialRes = await fetchOnce(initialUrl, initialUrl.origin);
  } catch (err) {
    if (err instanceof NetworkPolicyError || err instanceof SpecImportError) throw err;
    if (timer.aborted || signal.aborted) {
      throw new SpecImportError('DISCOVERY_TIMEOUT', 'Tempo limite atingido ao inspecionar o link da API.');
    }
    throw new SpecImportError('DISCOVERY_UNREACHABLE', 'Não foi possível conectar ao endereço informado.');
  }
  const resolvedBaseUrl = initialRes?.url ?? initialUrl;
  const baseOrigin = resolvedBaseUrl.origin;
  const docsUrl = resolvedBaseUrl.toString();

  if (initialRes?.ok && initialRes.text.trim()) {
    // 1a. A URL já aponta diretamente para um documento OpenAPI/Swagger/Postman?
    const direct = tryParseWithHint(initialRes.text, resolvedBaseUrl.toString(), docsUrl, baseOrigin);
    if (direct) {
      return { preview: direct, specUrl: resolvedBaseUrl.toString(), probedCount };
    }
  }

  // Passo 2: se for página HTML de documentação, extrair links/configs/init-scripts (sem executar JS)
  let frameworkHint: string | undefined;
  let skippedCrossOrigin = false;
  const htmlCandidates: CandidateRef[] = [];

  const looksHtml =
    initialRes &&
    (initialRes.contentType.includes('html') || /^\s*<(?:!doctype|html|head|body|div|script|redoc|rapi-doc)/i.test(initialRes.text));

  if (initialRes?.ok && looksHtml) {
    const inspected = inspectDocsHtml(initialRes.text, resolvedBaseUrl, baseOrigin);
    frameworkHint = inspected.frameworkHint;
    skippedCrossOrigin = inspected.skippedCrossOrigin;
    htmlCandidates.push(...inspected.candidates);

    // 2a. Spec embutido diretamente no HTML (SwaggerUIBundle({ spec: {...} }))
    if (inspected.inlineJsonSpec) {
      const inlinePreview = tryParseWithHint(
        inspected.inlineJsonSpec,
        resolvedBaseUrl.toString(),
        docsUrl,
        baseOrigin,
        frameworkHint ?? 'Swagger UI (inline)',
      );
      if (inlinePreview) {
        return { preview: inlinePreview, specUrl: resolvedBaseUrl.toString(), probedCount };
      }
    }

    // 2b. Scripts de inicialização same-origin (ex.: NestJS / swagger-ui-express swagger-ui-init.js)
    for (const scriptUrl of inspected.initScripts.slice(0, 2)) {
      let jsRes: FetchedResource | null = null;
      try {
        jsRes = await fetchOnce(scriptUrl, baseOrigin);
      } catch (err) {
        if (err instanceof SpecImportError) throw err;
        continue;
      }
      if (!jsRes?.ok || !jsRes.text) continue;

      const embedded = tryExtractInlineJsonSpec(jsRes.text, ['swaggerDoc', 'spec']);
      if (embedded) {
        const preview = tryParseWithHint(
          embedded,
          jsRes.url.toString(),
          docsUrl,
          baseOrigin,
          frameworkHint ? `${frameworkHint} (init)` : 'Swagger UI (NestJS/Express)',
        );
        if (preview) {
          return { preview, specUrl: jsRes.url.toString(), probedCount };
        }
      }

      for (const m of jsRes.text.matchAll(/["']?(?:swaggerUrl|url|configUrl)["']?\s*[:=]\s*["']([^"'\s]+)["']/gi)) {
        const { url, crossOrigin } = tryResolveSameOrigin(m[1], jsRes.url, baseOrigin);
        if (crossOrigin) skippedCrossOrigin = true;
        if (url) htmlCandidates.unshift({ url, priority: 8, frameworkHint: frameworkHint ?? 'Swagger UI' });
      }
    }

    // 2c. Testar cada link extraído do HTML
    for (const candidate of htmlCandidates) {
      let res: FetchedResource | null = null;
      try {
        res = await fetchOnce(candidate.url, baseOrigin);
      } catch (err) {
        if (err instanceof SpecImportError) throw err;
        continue;
      }
      if (!res?.ok || !res.text.trim()) continue;

      const parsed = tryParseWithHint(res.text, res.url.toString(), docsUrl, baseOrigin, candidate.frameworkHint ?? frameworkHint);
      if (parsed) {
        return { preview: parsed, specUrl: res.url.toString(), probedCount };
      }

      // Caso seja um swagger-config (ex.: Springdoc /v3/api-docs/swagger-config), seguir o link interno same-origin
      const nestedUrls = extractSwaggerConfigUrls(res.text, res.url, baseOrigin);
      for (const nested of nestedUrls.slice(0, 2)) {
        let nestedRes: FetchedResource | null = null;
        try {
          nestedRes = await fetchOnce(nested, baseOrigin);
        } catch (err) {
          if (err instanceof SpecImportError) throw err;
          continue;
        }
        if (!nestedRes?.ok || !nestedRes.text.trim()) continue;
        const nestedParsed = tryParseWithHint(
          nestedRes.text,
          nestedRes.url.toString(),
          docsUrl,
          baseOrigin,
          candidate.frameworkHint ?? frameworkHint ?? 'Swagger UI',
        );
        if (nestedParsed) {
          return { preview: nestedParsed, specUrl: nestedRes.url.toString(), probedCount };
        }
      }
    }
  }

  // Passo 3: probing limitado de caminhos bem-conhecidos na mesma origem
  const wellKnown = buildWellKnownCandidates(resolvedBaseUrl, frameworkHint);
  for (const probeUrl of wellKnown) {
    if (probedCount >= MAX_TOTAL_FETCHES) break;
    let res: FetchedResource | null = null;
    try {
      res = await fetchOnce(probeUrl, baseOrigin);
    } catch (err) {
      if (err instanceof SpecImportError) throw err;
      continue;
    }
    if (!res?.ok || !res.text.trim()) continue;
    const parsed = tryParseWithHint(res.text, res.url.toString(), docsUrl, baseOrigin, frameworkHint);
    if (parsed) {
      return { preview: parsed, specUrl: res.url.toString(), probedCount };
    }
  }

  const crossOriginNote = skippedCrossOrigin
    ? ' Um link de especificação em outro domínio foi ignorado por política de mesma origem; cole a URL direta da especificação ou envie o arquivo JSON/YAML.'
    : '';
  throw new SpecImportError(
    'SPEC_DISCOVERY_FAILED',
    `Não foi possível localizar uma especificação OpenAPI, Swagger, Knuckles Scribe ou Postman válida neste endereço.${crossOriginNote}`,
  );
}
