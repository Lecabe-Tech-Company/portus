import { performance } from 'node:perf_hooks';
import { NetworkPolicyError, parsePublicUrl } from './net';
import {
  buildPreviewFromCrawledEndpoints,
  extractChildDocsFromHtml,
  parseEndpointFromDocContent,
  type ParsedDocEndpoint,
} from './docs-crawl';
import {
  MAX_SPEC_BYTES,
  SpecImportError,
  parseApiSpec,
  type ApiImportPreview,
  type DiscoveredSpecRef,
} from './openapi-import';
import { assertRedirectOrigin, isSensitiveHeader, pinnedHttpRequest } from './pinned-http';
import { abortable } from './rest-safety';

const DISCOVERY_TIMEOUT_MS = 25_000;
const MAX_CRAWL_PAGES = 30;
const CRAWL_CONCURRENCY = 8;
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

    const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
    const text = await readBoundedText(res, MAX_SPEC_BYTES, signal);
    if (text === null) {
      throw new SpecImportError(
        'SPEC_TOO_LARGE',
        `O documento retornado por ${currentUrl.pathname} excede o limite de ${(MAX_SPEC_BYTES / 1024 / 1024).toFixed(0)} MiB.`,
      );
    }
    return {
      url: currentUrl,
      status: res.status,
      ok: res.ok,
      contentType,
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
  /** Fallback de spec parcial (ex.: ReadMe document.api.schema de 1 endpoint), usado só se a spec completa falhar. */
  fallbackInlineJsonSpec: string | null;
  /** Link <link rel="alternate" type="text/markdown" href="..."> quando exposto pelo portal (ex.: Mintlify v2). */
  alternateMarkdownUrl: URL | null;
  discoveredSpecs: DiscoveredSpecRef[];
  skippedCrossOrigin: boolean;
}

function labelFromUrl(url: URL, fallback?: string): string {
  if (fallback?.trim()) return fallback.trim().slice(0, 80);
  const seg = url.pathname.split('/').filter(Boolean).pop();
  return (seg || url.pathname || 'openapi').slice(0, 80);
}

/** Extrai links same-origin de uma página HTML de índice (ex.: ReadMe /openapi listando /openapi/*.json). */
function extractOpenApiDirectoryLinks(
  html: string,
  pageUrl: URL,
  baseOrigin: string,
): { url: URL; label: string }[] {
  const out: { url: URL; label: string }[] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = m[1];
    if (!/(?:\/openapi\/|\.(?:json|ya?ml)(?:\?|$)|docs\.openapi|swagger\.(?:json|ya?ml)|api-docs)/i.test(href)) continue;
    const { url } = tryResolveSameOrigin(href, pageUrl, baseOrigin);
    if (!url) continue;
    const key = url.toString();
    if (seen.has(key)) continue;
    seen.add(key);
    const textLabel = m[2].replace(/<[^>]+>/g, '').trim();
    out.push({ url, label: labelFromUrl(url, textLabel) });
  }
  return out;
}

/** Inspeciona HTML de portais de documentação (Swagger UI, Knuckles Scribe, ReadMe, Redoc, Scalar, RapiDoc, Stoplight, Mintlify) sem executar JS. */
function inspectDocsHtml(html: string, pageUrl: URL, baseOrigin: string): HtmlInspection {
  const candidates: CandidateRef[] = [];
  const initScripts: URL[] = [];
  const discoveredSpecs: DiscoveredSpecRef[] = [];
  const seen = new Set<string>();
  const seenDiscovered = new Set<string>();
  let skippedCrossOrigin = false;
  let fallbackInlineJsonSpec: string | null = null;
  let alternateMarkdownUrl: URL | null = null;

  const registerDiscovered = (url: URL, label?: string) => {
    const key = url.toString();
    if (seenDiscovered.has(key)) return;
    seenDiscovered.add(key);
    discoveredSpecs.push({ url: key, label: labelFromUrl(url, label) });
  };

  const addCandidate = (rawRef: string, priority: number, frameworkHint?: string, label?: string, trackDiscovered = false) => {
    const { url, crossOrigin } = tryResolveSameOrigin(rawRef, pageUrl, baseOrigin);
    if (crossOrigin) {
      skippedCrossOrigin = true;
      return;
    }
    if (!url) return;
    if (trackDiscovered) registerDiscovered(url, label);
    const key = url.toString();
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ url, priority, frameworkHint });
  };

  let frameworkHint: string | undefined;
  const lowerHtml = html.toLowerCase();

  // 1. Detectar framework dominante na página
  const isReadMe =
    /<meta\b[^>]*name=["']readme-(?:deploy|subdomain)["']/i.test(html) ||
    /id=["']ssr-props["'][^>]*type=["']application\/x-ssr-props["']/i.test(html) ||
    /cdn\.readme\.io/i.test(html);
  const isScribe =
    /knuckles|scribe/i.test(html) &&
    (/(?:docs\.openapi|docs\.postman|openapi\.yaml|collection\.json)/i.test(html) || /theme-default|tryItOut/i.test(html));
  const isSwaggerUi = /swagger-ui|swaggeruibundle/i.test(html);
  const isRedoc = /<redoc\b|redoc\.init\s*\(/i.test(html);
  const isScalar = /@scalar\/api-reference|scalar-api-reference|id=["']api-reference["']/i.test(html);
  const isRapiDoc = /<rapi-doc\b/i.test(html);
  const isStoplight = /<elements-api\b|@stoplight\/elements/i.test(html);
  const isMintlify = /mintlify|__mintAssets|data-mint-head|x-mintlify-client-version/i.test(html);

  if (isReadMe) frameworkHint = 'ReadMe';
  else if (isScribe) frameworkHint = 'Knuckles Scribe';
  else if (isSwaggerUi) frameworkHint = 'Swagger UI';
  else if (isRedoc) frameworkHint = 'Redoc';
  else if (isScalar) frameworkHint = 'Scalar';
  else if (isRapiDoc) frameworkHint = 'RapiDoc';
  else if (isStoplight) frameworkHint = 'Stoplight Elements';
  else if (isMintlify) frameworkHint = 'Mintlify';

  // Link <link rel="alternate" type="text/markdown" href="..."> (Mintlify v2, portais AI-ready)
  const altMdMatch =
    html.match(/<link\b[^>]*\btype=["']text\/markdown["'][^>]*\bhref=["']([^"']+)["'][^>]*>/i) ??
    html.match(/<link\b[^>]*\bhref=["']([^"']+\.md)["'][^>]*\btype=["']text\/markdown["'][^>]*>/i);
  if (altMdMatch?.[1]) {
    const { url } = tryResolveSameOrigin(altMdMatch[1], pageUrl, baseOrigin);
    if (url) alternateMarkdownUrl = url;
  }

  // 1b. ReadMe.com: extrair apiDefinitions + document.api.schema do <script id="ssr-props">
  if (isReadMe) {
    const ssrMatch = html.match(/<script\b[^>]*\bid=["']ssr-props["'][^>]*>([\s\S]*?)<\/script>/i);
    if (ssrMatch?.[1]) {
      try {
        const props = JSON.parse(ssrMatch[1]) as Record<string, unknown>;
        const docApi = (props.document as Record<string, unknown> | undefined)?.api as Record<string, unknown> | undefined;
        const pageSchema = docApi?.schema as Record<string, unknown> | undefined;
        const pageTitle =
          typeof (pageSchema?.info as Record<string, unknown> | undefined)?.title === 'string'
            ? String((pageSchema!.info as Record<string, unknown>).title).trim().toLowerCase()
            : '';

        if (pageSchema && typeof pageSchema === 'object' && ('openapi' in pageSchema || 'swagger' in pageSchema)) {
          fallbackInlineJsonSpec = JSON.stringify(pageSchema);
        }

        // Prefixo de projeto/versão caso o portal ReadMe use subpath (ex.: /main/reference/... ou /v3.0/reference/...)
        const subPrefixMatch = pageUrl.pathname.match(/^(\/[^/]+)\/(?:reference|docs)\b/i);
        const subPrefix = subPrefixMatch ? subPrefixMatch[1] : '';

        if (Array.isArray(props.apiDefinitions)) {
          for (const rawDef of props.apiDefinitions) {
            if (!rawDef || typeof rawDef !== 'object') continue;
            const def = rawDef as Record<string, unknown>;
            const filename = typeof def.filename === 'string' ? def.filename.trim() : '';
            if (!filename || /[\\/\s]/.test(filename)) continue;
            const stem = filename.replace(/\.(?:json|ya?ml)$/i, '').toLowerCase();
            const matchesCurrentPage = Boolean(pageTitle && (stem === pageTitle || pageTitle.includes(stem) || stem.includes(pageTitle)));
            const prio = matchesCurrentPage ? 4 : 7;
            const specPath = `/openapi/${encodeURIComponent(filename)}`;
            addCandidate(specPath, prio, 'ReadMe', filename, true);
            if (subPrefix) {
              addCandidate(`${subPrefix}${specPath}`, prio + 2, 'ReadMe', filename, false);
            }
          }
        }
      } catch {
        // ssr-props inválido; segue com fallback de diretório /openapi
      }
    }
    // Índice oficial do ReadMe que lista todos os arquivos OpenAPI na mesma origem
    addCandidate('/openapi', 18, 'ReadMe');
  }

  // 1c. Mintlify (v1 __NEXT_DATA__ e v2 Vite/React Router): extrair todos os arquivos OpenAPI declarados no portal
  if (isMintlify) {
    const currentPathNorm = pageUrl.pathname.replace(/\/+$/, '');
    const mintSpecs = new Map<string, { specPath: string; matchesCurrent: boolean }>();

    // Formato Mintlify v2/v1 em metadados de navegação: "openapi":"openapi/psp.json POST /transactions","href":"/pt-BR/transactions/create"
    for (const m of html.matchAll(
      /\\?"openapi\\?"\s*:\s*\\?"([A-Za-z0-9_./-]+\.(?:json|ya?ml))(?:\s+(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+[^"\\]*)?\\?"/gi,
    )) {
      const rawSpec = m[1].trim();
      if (!rawSpec || /^https?:\/\//i.test(rawSpec)) continue;
      const specPath = rawSpec.startsWith('/') ? rawSpec : `/${rawSpec.replace(/^\.\//, '')}`;
      // Verifica se o href dentro do mesmo objeto JSON `{ ... }` corresponde à página atual colada pelo usuário
      const idx = m.index ?? 0;
      const objStart = Math.max(idx - 250, html.lastIndexOf('{', idx));
      const closeBrace = html.indexOf('}', idx + m[0].length);
      const objEnd = closeBrace >= 0 ? Math.min(closeBrace + 1, idx + m[0].length + 250) : idx + m[0].length + 250;
      const windowSlice = html.slice(Math.max(0, objStart), objEnd);
      const hrefMatch = windowSlice.match(/\\?"href\\?"\s*:\s*\\?"([^"\\]+)\\?"/i);
      const hrefNorm = hrefMatch?.[1]?.replace(/\/+$/, '') ?? '';
      const matchesCurrent = Boolean(currentPathNorm && hrefNorm && hrefNorm === currentPathNorm);
      const prev = mintSpecs.get(specPath);
      if (!prev || (matchesCurrent && !prev.matchesCurrent)) {
        mintSpecs.set(specPath, { specPath, matchesCurrent });
      }
    }

    for (const { specPath, matchesCurrent } of mintSpecs.values()) {
      addCandidate(specPath, matchesCurrent ? 4 : 7, 'Mintlify', undefined, true);
    }

    // Fallback Mintlify v1 (__NEXT_DATA__)
    const nextMatch = html.match(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
    if (nextMatch?.[1]) {
      for (const m of nextMatch[1].matchAll(/"(\/[A-Za-z0-9_./-]*?(?:openapi|swagger)[^"\\]*\.(?:json|ya?ml))"/gi)) {
        addCandidate(m[1], 10, 'Mintlify', undefined, true);
      }
    }
  }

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
  if (isSwaggerUi) {
    for (const m of html.matchAll(/(?:["']?(?:url|swaggerUrl|openapiUrl|specUrl|spec_url)["']?\s*[:=]\s*)["']([^"'\s]+)["']/gi)) {
      const val = m[1];
      if (/\.(?:css|png|jpg|jpeg|svg|ico|woff2?|ttf)(?:\?|$)/i.test(val)) continue;
      if (/^https?:\/\/(?:cdn|unpkg|cdnjs|fonts)\./i.test(val)) continue;
      if (/(?:openapi|swagger|api-docs|docs-json|api-json|spec|schema|\.(?:json|ya?ml)(?:\?|$))/i.test(val)) {
        addCandidate(val, 15, frameworkHint ?? 'Swagger UI');
      }
    }
    // Swagger UI `configUrl` (ex.: Springdoc /v3/api-docs/swagger-config)
    for (const m of html.matchAll(/["']?configUrl["']?\s*[:=]\s*["']([^"'\s]+)["']/gi)) {
      addCandidate(m[1], 16, 'Swagger UI');
    }
  } else if (!isReadMe && !isMintlify && (lowerHtml.includes('openapi') || lowerHtml.includes('swagger'))) {
    for (const m of html.matchAll(/(?:["']?(?:swaggerUrl|openapiUrl|specUrl|spec_url)["']?\s*[:=]\s*)["']([^"'\s]+)["']/gi)) {
      const val = m[1];
      if (/\.(?:css|png|jpg|jpeg|svg|ico|woff2?|ttf)(?:\?|$)/i.test(val)) continue;
      if (/^https?:\/\/(?:cdn|unpkg|cdnjs|fonts)\./i.test(val)) continue;
      addCandidate(val, 15, frameworkHint ?? 'OpenAPI');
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

  // 5. Links <link rel="alternate"> e <a href="..."> (Knuckles Scribe, ReadMe /openapi, FastAPI, Django, Laravel, etc.)
  for (const m of html.matchAll(/<(?:a|link)\b[^>]*?\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    const href = m[1];
    if (/\/openapi\/[^"'?#]+\.(?:json|ya?ml)/i.test(href)) {
      addCandidate(href, 8, frameworkHint ?? 'OpenAPI', undefined, true);
    } else if (/docs\.openapi|openapi\.(?:ya?ml|json)/i.test(href)) {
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
  return {
    frameworkHint,
    candidates,
    initScripts,
    inlineJsonSpec,
    fallbackInlineJsonSpec,
    alternateMarkdownUrl,
    discoveredSpecs,
    skippedCrossOrigin,
  };
}

/** Constrói lista ordenada de caminhos bem-conhecidos (OpenAPI, Swagger, Knuckles Scribe, ReadMe, NestJS, Springdoc, FastAPI, .NET). */
function buildWellKnownCandidates(pageUrl: URL, frameworkHint?: string): URL[] {
  const origin = pageUrl.origin;
  const pathname = pageUrl.pathname.replace(/\/+$/, '');
  const baseDir = pathname && !/\.[a-z0-9]+$/i.test(pathname) ? pathname : pathname.replace(/\/[^/]+$/, '');

  const scribeFirst = frameworkHint?.toLowerCase().includes('scribe');
  const readmeFirst = frameworkHint?.toLowerCase().includes('readme');
  const relativeToDir = scribeFirst
    ? ['/openapi.yaml', '/openapi.json', '/collection.json']
    : ['/openapi.json', '/openapi.yaml', '/swagger.json'];

  const rootPaths = readmeFirst
    ? ['/openapi', '/openapi.json', '/openapi.yaml', '/swagger.json']
    : scribeFirst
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
          '/openapi',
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
  if (baseDir && baseDir !== '/' && !readmeFirst) {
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
  discoveredSpecs?: DiscoveredSpecRef[],
): ApiImportPreview | null {
  try {
    const preview = parseApiSpec(rawText, {
      fallbackOrigin,
      docsUrl,
      specUrl,
      detectedFramework: frameworkHint,
    });
    if (discoveredSpecs && discoveredSpecs.length > 1) {
      preview.discoveredSpecs = discoveredSpecs;
    }
    return preview;
  } catch (err) {
    // Erros de segurança / tamanho / ref externa devem propagar imediatamente e não ser engolidos como "não é spec"
    if (err instanceof SpecImportError && (err.code === 'EXTERNAL_REF_DENIED' || err.code === 'YAML_UNSAFE_TAG' || err.code === 'SPEC_TOO_LARGE')) {
      throw err;
    }
    return null;
  }
}

/** Verifica se um JSON retornado é um `swagger-config` do Springdoc/Swagger UI (`{ url, urls }`). */
function extractSwaggerConfigUrls(rawText: string, configUrl: URL, baseOrigin: string): { url: URL; label: string }[] {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
    const found: { url: URL; label: string }[] = [];
    if (typeof parsed.url === 'string') {
      const { url } = tryResolveSameOrigin(parsed.url, configUrl, baseOrigin);
      if (url) found.push({ url, label: labelFromUrl(url) });
    }
    if (Array.isArray(parsed.urls)) {
      for (const item of parsed.urls) {
        if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).url === 'string') {
          const rec = item as Record<string, unknown>;
          const { url } = tryResolveSameOrigin(String(rec.url), configUrl, baseOrigin);
          if (url) found.push({ url, label: labelFromUrl(url, typeof rec.name === 'string' ? rec.name : undefined) });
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
 * ReadMe, Redoc, Scalar, RapiDoc, Stoplight, Mintlify ou Postman Collection v2 a partir de um link de API/documentação.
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

    // 1b. Alguns portais (ex.: Stripe Docs) negociam `Accept: application/json` devolvendo JSON interno da SPA em vez de HTML.
    // Se a resposta inicial não for HTML nem spec válida, buscar explicitamente a versão HTML da página.
    const isInitialHtml =
      initialRes.contentType.includes('html') ||
      /^\s*<(?:!doctype|html|head|body|div|script|style|redoc|rapi-doc)/i.test(initialRes.text);
    if (!isInitialHtml) {
      try {
        const htmlHeaders = { ...headers, Accept: 'text/html, application/xhtml+xml;q=0.9, */*;q=0.5' };
        const htmlRes = await fetchSameOrigin(resolvedBaseUrl, baseOrigin, htmlHeaders, sensitive, signal);
        if (htmlRes?.ok && htmlRes.text.trim()) {
          initialRes = htmlRes;
        }
      } catch (err) {
        if (err instanceof NetworkPolicyError) throw err;
      }
    }
  }

  // Passo 2: se for página HTML de documentação, extrair links/configs/init-scripts (sem executar JS)
  let frameworkHint: string | undefined;
  let skippedCrossOrigin = false;
  let fallbackInlineJsonSpec: string | null = null;
  let alternateMarkdownUrl: URL | null = null;
  const htmlCandidates: CandidateRef[] = [];
  const discoveredSpecs: DiscoveredSpecRef[] = [];
  const addDiscoveredSpec = (ref: DiscoveredSpecRef) => {
    if (!discoveredSpecs.some((s) => s.url === ref.url)) discoveredSpecs.push(ref);
  };

  const looksHtml =
    initialRes &&
    (initialRes.contentType.includes('html') || /^\s*<(?:!doctype|html|head|body|div|script|style|redoc|rapi-doc)/i.test(initialRes.text));

  if (initialRes?.ok && looksHtml) {
    const inspected = inspectDocsHtml(initialRes.text, resolvedBaseUrl, baseOrigin);
    frameworkHint = inspected.frameworkHint;
    skippedCrossOrigin = inspected.skippedCrossOrigin;
    fallbackInlineJsonSpec = inspected.fallbackInlineJsonSpec;
    alternateMarkdownUrl = inspected.alternateMarkdownUrl;
    htmlCandidates.push(...inspected.candidates);
    for (const s of inspected.discoveredSpecs) addDiscoveredSpec(s);

    // 2a. Spec completo embutido diretamente no HTML (SwaggerUIBundle({ spec: {...} }))
    if (inspected.inlineJsonSpec) {
      const inlinePreview = tryParseWithHint(
        inspected.inlineJsonSpec,
        resolvedBaseUrl.toString(),
        docsUrl,
        baseOrigin,
        frameworkHint ?? 'Swagger UI (inline)',
        discoveredSpecs,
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
          discoveredSpecs,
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

    // 2c. Testar cada link extraído do HTML (suporta também índices HTML como ReadMe /openapi e swagger-config JSON)
    for (const candidate of htmlCandidates) {
      let res: FetchedResource | null = null;
      try {
        res = await fetchOnce(candidate.url, baseOrigin);
      } catch (err) {
        if (err instanceof SpecImportError) throw err;
        continue;
      }
      if (!res?.ok || !res.text.trim()) continue;

      const parsed = tryParseWithHint(
        res.text,
        res.url.toString(),
        docsUrl,
        baseOrigin,
        candidate.frameworkHint ?? frameworkHint,
        discoveredSpecs,
      );
      if (parsed) {
        return { preview: parsed, specUrl: res.url.toString(), probedCount };
      }

      // Caso seja um índice HTML (ex.: ReadMe /openapi listando /openapi/*.json), extrair e seguir links same-origin
      if (res.contentType.includes('html') || /^\s*</.test(res.text)) {
        const dirLinks = extractOpenApiDirectoryLinks(res.text, res.url, baseOrigin);
        for (const item of dirLinks) addDiscoveredSpec({ url: item.url.toString(), label: item.label });
        for (const item of dirLinks.slice(0, 3)) {
          let dirRes: FetchedResource | null = null;
          try {
            dirRes = await fetchOnce(item.url, baseOrigin);
          } catch (err) {
            if (err instanceof SpecImportError) throw err;
            continue;
          }
          if (!dirRes?.ok || !dirRes.text.trim()) continue;
          const dirParsed = tryParseWithHint(
            dirRes.text,
            dirRes.url.toString(),
            docsUrl,
            baseOrigin,
            candidate.frameworkHint ?? frameworkHint ?? 'OpenAPI',
            discoveredSpecs,
          );
          if (dirParsed) {
            return { preview: dirParsed, specUrl: dirRes.url.toString(), probedCount };
          }
        }
        continue;
      }

      // Caso seja um swagger-config (ex.: Springdoc /v3/api-docs/swagger-config), seguir o link interno same-origin
      const nestedUrls = extractSwaggerConfigUrls(res.text, res.url, baseOrigin);
      for (const item of nestedUrls) addDiscoveredSpec({ url: item.url.toString(), label: item.label });
      for (const nested of nestedUrls.slice(0, 2)) {
        let nestedRes: FetchedResource | null = null;
        try {
          nestedRes = await fetchOnce(nested.url, baseOrigin);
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
          discoveredSpecs,
        );
        if (nestedParsed) {
          return { preview: nestedParsed, specUrl: nestedRes.url.toString(), probedCount };
        }
      }
    }
    // 2c-bis. Mintlify: se o usuário colou a página inicial/guias sem referência OpenAPI direta, inspecionar até 2 abas de topo (ex.: "API Reference")
    if (frameworkHint === 'Mintlify' && htmlCandidates.length === 0) {
      const tabLinks: { url: URL; score: number }[] = [];
      const seenTabs = new Set<string>([resolvedBaseUrl.toString()]);
      for (const m of initialRes.text.matchAll(/<a\b[^>]*?\bhref\s*=\s*["'](\/[^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
        const href = m[1];
        if (/\.(?:css|js|png|jpe?g|svg|ico|xml|txt|md)$/i.test(href) || /^\/_mintlify\//i.test(href)) continue;
        const { url } = tryResolveSameOrigin(href, resolvedBaseUrl, baseOrigin);
        if (!url) continue;
        const key = url.toString();
        if (seenTabs.has(key)) continue;
        seenTabs.add(key);
        const text = m[2].replace(/<[^>]+>/g, ' ').trim();
        const isApiHint = /\b(?:api|reference|refer[eê]ncia|endpoints?|swagger|openapi)\b/i.test(`${href} ${text}`);
        const depth = url.pathname.split('/').filter(Boolean).length;
        tabLinks.push({ url, score: (isApiHint ? 0 : 10) + depth });
      }
      tabLinks.sort((a, b) => a.score - b.score);
      for (const tab of tabLinks.slice(0, 2)) {
        let tabRes: FetchedResource | null = null;
        try {
          tabRes = await fetchOnce(tab.url, baseOrigin);
        } catch (err) {
          if (err instanceof SpecImportError) throw err;
          continue;
        }
        if (!tabRes?.ok || !tabRes.text.trim() || !tabRes.contentType.includes('html')) continue;
        const tabInspected = inspectDocsHtml(tabRes.text, tabRes.url, baseOrigin);
        for (const s of tabInspected.discoveredSpecs) addDiscoveredSpec(s);
        for (const cand of tabInspected.candidates.slice(0, 3)) {
          let specRes: FetchedResource | null = null;
          try {
            specRes = await fetchOnce(cand.url, baseOrigin);
          } catch (err) {
            if (err instanceof SpecImportError) throw err;
            continue;
          }
          if (!specRes?.ok || !specRes.text.trim()) continue;
          const parsed = tryParseWithHint(
            specRes.text,
            specRes.url.toString(),
            docsUrl,
            baseOrigin,
            cand.frameworkHint ?? 'Mintlify',
            discoveredSpecs,
          );
          if (parsed) return { preview: parsed, specUrl: specRes.url.toString(), probedCount };
        }
      }
    }
  }

  // Passo 2d: se o portal anunciou versão Markdown (<link rel="alternate" type="text/markdown">),
  // verificar se ela referencia ou embute um bloco OpenAPI (comum em Mintlify v2 e portais AI-ready)
  if (alternateMarkdownUrl) {
    let mdRes: FetchedResource | null = null;
    try {
      mdRes = await fetchOnce(alternateMarkdownUrl, baseOrigin);
    } catch (err) {
      if (err instanceof SpecImportError) throw err;
    }
    if (mdRes?.ok && mdRes.text.trim()) {
      const fenceRef = mdRes.text.match(/`{3,4}(?:ya?ml|json)\s+([A-Za-z0-9_./-]+\.(?:json|ya?ml))\b/i);
      if (fenceRef?.[1]) {
        const refPath = fenceRef[1].startsWith('/') ? fenceRef[1] : `/${fenceRef[1].replace(/^\.\//, '')}`;
        const { url: refUrl } = tryResolveSameOrigin(refPath, resolvedBaseUrl, baseOrigin);
        if (refUrl) {
          addDiscoveredSpec({ url: refUrl.toString(), label: labelFromUrl(refUrl) });
          try {
            const specRes = await fetchOnce(refUrl, baseOrigin);
            if (specRes?.ok && specRes.text.trim()) {
              const parsed = tryParseWithHint(
                specRes.text,
                specRes.url.toString(),
                docsUrl,
                baseOrigin,
                frameworkHint ?? 'Mintlify',
                discoveredSpecs,
              );
              if (parsed) return { preview: parsed, specUrl: specRes.url.toString(), probedCount };
            }
          } catch (err) {
            if (err instanceof SpecImportError) throw err;
          }
        }
      }
      if (!fallbackInlineJsonSpec) {
        const inlineFence = mdRes.text.match(/##\s+OpenAPI[\s\S]*?`{3,4}(?:ya?ml|json)[^\n]*\n([\s\S]*?)\n`{3,4}/i);
        if (inlineFence?.[1] && /^\s*(?:openapi|swagger)\s*:/im.test(inlineFence[1])) {
          fallbackInlineJsonSpec = inlineFence[1];
        }
      }
    }
  }

  // Pré-analisar se o HTML tem árvore de páginas filhas (ex.: Stripe Docs /api -> /api/customers/create)
  const extractedTree = initialRes?.ok && looksHtml ? extractChildDocsFromHtml(initialRes.text, resolvedBaseUrl, baseOrigin) : null;
  const hasRichChildDocs = Boolean(extractedTree && (extractedTree.childPages.length >= 2 || extractedTree.groups.length >= 1));

  // Passo 3: probing limitado em lotes paralelos de caminhos bem-conhecidos na mesma origem
  const wellKnown = buildWellKnownCandidates(resolvedBaseUrl, frameworkHint);
  const wellKnownLimit = hasRichChildDocs ? 2 : MAX_TOTAL_FETCHES;
  const wellKnownTargets = wellKnown.slice(0, wellKnownLimit);
  const PROBE_BATCH = 4;

  for (let i = 0; i < wellKnownTargets.length; i += PROBE_BATCH) {
    if (probedCount >= MAX_TOTAL_FETCHES) break;
    const remainingBudget = MAX_TOTAL_FETCHES - probedCount;
    const batch = wellKnownTargets.slice(i, i + Math.min(PROBE_BATCH, remainingBudget));
    const batchResults = await Promise.all(
      batch.map(async (probeUrl) => {
        try {
          return await fetchOnce(probeUrl, baseOrigin);
        } catch (err) {
          if (err instanceof SpecImportError) throw err;
          return null;
        }
      }),
    );

    for (const res of batchResults) {
      if (!res?.ok || !res.text.trim()) continue;
      const parsed = tryParseWithHint(res.text, res.url.toString(), docsUrl, baseOrigin, frameworkHint, discoveredSpecs);
      if (parsed) {
        return { preview: parsed, specUrl: res.url.toString(), probedCount };
      }

      // Se um caminho bem-conhecido como /openapi retornar índice HTML de specs (ex.: ReadMe), seguir os links same-origin
      if (!hasRichChildDocs && (res.contentType.includes('html') || /^\s*</.test(res.text))) {
        const dirLinks = extractOpenApiDirectoryLinks(res.text, res.url, baseOrigin);
        for (const item of dirLinks) addDiscoveredSpec({ url: item.url.toString(), label: item.label });
        for (const item of dirLinks.slice(0, 3)) {
          let dirRes: FetchedResource | null = null;
          try {
            dirRes = await fetchOnce(item.url, baseOrigin);
          } catch (err) {
            if (err instanceof SpecImportError) throw err;
            continue;
          }
          if (!dirRes?.ok || !dirRes.text.trim()) continue;
          const dirParsed = tryParseWithHint(
            dirRes.text,
            dirRes.url.toString(),
            docsUrl,
            baseOrigin,
            frameworkHint ?? 'ReadMe',
            discoveredSpecs,
          );
          if (dirParsed) {
            return { preview: dirParsed, specUrl: dirRes.url.toString(), probedCount };
          }
        }
      }
    }
  }

  // Passo 4: fallback para spec embutido parcial da página atual (ex.: ReadMe document.api.schema quando /openapi/* está desabilitado)
  if (fallbackInlineJsonSpec) {
    const partial = tryParseWithHint(
      fallbackInlineJsonSpec,
      resolvedBaseUrl.toString(),
      docsUrl,
      baseOrigin,
      frameworkHint ? `${frameworkHint} (página atual)` : 'OpenAPI (página atual)',
      discoveredSpecs,
    );
    if (partial) {
      partial.warnings.unshift(
        'Apenas o endpoint da página atual foi encontrado no HTML (o portal não expôs o arquivo OpenAPI completo em /openapi).',
      );
      return { preview: partial, specUrl: resolvedBaseUrl.toString(), probedCount };
    }
  }

  // Passo 5: crawler same-origin limitado em páginas filhas (ex.: Stripe Docs /api -> .md / HTML com curl + Response JSON)
  if (initialRes?.ok && looksHtml && extractedTree) {
    const toMdUrl = (u: URL): URL => {
      const cleanPath = u.pathname.replace(/\/+$/, '');
      if (!cleanPath || cleanPath.endsWith('.md')) return u;
      const md = new URL(u.toString());
      md.pathname = `${cleanPath}.md`;
      return md;
    };

    const fetchDocResource = async (target: URL): Promise<FetchedResource | null> => {
      if (performance.now() - started >= DISCOVERY_TIMEOUT_MS - 1_500 || signal.aborted) return null;
      probedCount++;
      try {
        return await fetchSameOrigin(target, baseOrigin, headers, sensitive, signal);
      } catch (err) {
        if (err instanceof NetworkPolicyError) throw err;
        return null;
      }
    };

    const crawledEndpoints: ParsedDocEndpoint[] = [];
    const seenEndpointKeys = new Set<string>();
    const addParsedEndpoint = (ep: ParsedDocEndpoint | null) => {
      if (!ep) return;
      const key = `${ep.method}:${ep.fullUrl}`;
      if (seenEndpointKeys.has(key)) return;
      seenEndpointKeys.add(key);
      crawledEndpoints.push(ep);
    };

    if (extractedTree.childPages.length > 0) {
      const targets = extractedTree.childPages.slice(0, MAX_CRAWL_PAGES);

      // Testa na primeira página filha se o portal serve versão `.md` leve (Stripe, ReadMe, Mintlify, etc.)
      let useMarkdownSuffix = false;
      const firstChild = targets[0];
      const firstMdRes = await fetchDocResource(toMdUrl(firstChild.url));
      if (firstMdRes?.ok && firstMdRes.text.trim() && !firstMdRes.contentType.includes('html') && !/^\s*<(?:!doctype|html)/i.test(firstMdRes.text)) {
        useMarkdownSuffix = true;
        addParsedEndpoint(parseEndpointFromDocContent(firstMdRes.text, firstChild.url.toString(), firstChild.title, firstChild.group));
      } else {
        const firstHtmlRes = await fetchDocResource(firstChild.url);
        if (firstHtmlRes?.ok && firstHtmlRes.text.trim()) {
          addParsedEndpoint(parseEndpointFromDocContent(firstHtmlRes.text, firstChild.url.toString(), firstChild.title, firstChild.group));
        }
      }

      // Busca o restante das páginas filhas em lotes paralelos limitados (concorrência 6)
      const rest = targets.slice(1);
      for (let i = 0; i < rest.length; i += CRAWL_CONCURRENCY) {
        if (performance.now() - started >= DISCOVERY_TIMEOUT_MS - 1_500 || signal.aborted) break;
        const batch = rest.slice(i, i + CRAWL_CONCURRENCY);
        const results = await Promise.all(
          batch.map(async (child) => {
            const fetchUrl = useMarkdownSuffix ? toMdUrl(child.url) : child.url;
            const res = await fetchDocResource(fetchUrl);
            if (!res?.ok || !res.text.trim()) return null;
            return parseEndpointFromDocContent(res.text, child.url.toString(), child.title, child.group);
          }),
        );
        for (const ep of results) addParsedEndpoint(ep);
      }

      if (crawledEndpoints.length > 0) {
        const preview = buildPreviewFromCrawledEndpoints({
          siteTitle: extractedTree.siteTitle,
          docsUrl,
          endpoints: crawledEndpoints,
          groups: extractedTree.groups,
          totalChildPages: extractedTree.childPages.length,
          crawledCount: targets.length,
          frameworkLabel: useMarkdownSuffix
            ? 'Documentação Markdown (páginas filhas)'
            : 'Documentação HTML (páginas filhas)',
        });
        return { preview, specUrl: docsUrl, probedCount };
      }
    } else {
      // Usuário colou uma página individual de endpoint (ex.: https://docs.stripe.com/api/customers/create)
      const pageMdRes = await fetchDocResource(toMdUrl(resolvedBaseUrl));
      if (pageMdRes?.ok && pageMdRes.text.trim() && !pageMdRes.contentType.includes('html') && !/^\s*<(?:!doctype|html)/i.test(pageMdRes.text)) {
        addParsedEndpoint(parseEndpointFromDocContent(pageMdRes.text, docsUrl, extractedTree.siteTitle));
      } else {
        addParsedEndpoint(parseEndpointFromDocContent(initialRes.text, docsUrl, extractedTree.siteTitle));
      }

      if (crawledEndpoints.length > 0) {
        const preview = buildPreviewFromCrawledEndpoints({
          siteTitle: extractedTree.siteTitle,
          docsUrl,
          endpoints: crawledEndpoints,
          groups: [],
          totalChildPages: 1,
          crawledCount: 1,
          frameworkLabel: 'Documentação de Endpoint (página única)',
        });
        return { preview, specUrl: docsUrl, probedCount };
      }
    }
  }

  const crossOriginNote = skippedCrossOrigin
    ? ' Um link de especificação em outro domínio foi ignorado por política de mesma origem; cole a URL direta da especificação ou envie o arquivo JSON/YAML.'
    : '';
  throw new SpecImportError(
    'SPEC_DISCOVERY_FAILED',
    `Não foi possível localizar uma especificação OpenAPI, Swagger, Knuckles Scribe, ReadMe, Postman ou documentação REST estruturada neste endereço.${crossOriginNote}`,
  );
}
