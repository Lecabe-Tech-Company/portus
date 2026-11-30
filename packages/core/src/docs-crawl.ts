import type { HttpMethod } from './db';
import {
  HTTP_METHODS,
  normalizeUrlParams,
  type UrlParamMapping,
} from './rest';
import {
  inferSchemaFromSample,
  toPlugwaySlug,
  type ApiImportPreview,
  type DetectedAuthScheme,
  type DiscoveredSpecRef,
  type ImportedOperationPreview,
} from './openapi-import';

export interface DiscoveredChildPage {
  url: URL;
  title: string;
  group?: string;
}

export interface DiscoveredDocGroup {
  url: URL;
  label: string;
  childCount: number;
}

export interface ExtractedDocsTree {
  siteTitle: string;
  groups: DiscoveredDocGroup[];
  childPages: DiscoveredChildPage[];
}

export interface ParsedDocEndpoint {
  method: HttpMethod;
  fullUrl: string;
  origin: string;
  path: string;
  name: string;
  description: string;
  tags: string[];
  urlParams: UrlParamMapping[];
  inputSchema: Record<string, unknown> | null;
  outputSchema: Record<string, unknown> | null;
  authSchemes: DetectedAuthScheme[];
  warnings: string[];
}

const SKIP_LEAF_SEGMENTS = new Set([
  'object',
  'authentication',
  'auth',
  'errors',
  'handling',
  'expanding_objects',
  'expanding-objects',
  'idempotent_requests',
  'idempotent-requests',
  'include_dependent_response_values',
  'metadata',
  'pagination',
  'auto',
  'request_ids',
  'request-ids',
  'connected-accounts',
  'connected_accounts',
  'versioning',
  'enums',
  'event-types',
  'event_types',
  'changelog',
  'overview',
  'intro',
  'introduction',
  'getting-started',
  'getting_started',
  'sdks',
  'libraries',
  'webhooks',
  'rate-limits',
  'rate_limits',
  'testing',
  'sandboxes',
]);

function stripHtmlTags(s: string): string {
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractBalancedObject(source: string, openBraceIdx: number, maxLen = 2_000_000): string | null {
  if (source[openBraceIdx] !== '{') return null;
  let depth = 0;
  let quote: '"' | "'" | null = null;
  let escaped = false;
  const maxEnd = Math.min(source.length, openBraceIdx + maxLen);
  for (let i = openBraceIdx; i < maxEnd; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(openBraceIdx, i + 1);
    }
  }
  return null;
}

function extractSiteTitle(html: string, pageUrl: URL): string {
  const ogSite = html.match(/<meta\b[^>]*property=["']og:site_name["'][^>]*content=["']([^"']+)["']/i)?.[1];
  const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const raw = stripHtmlTags(ogSite || titleTag || pageUrl.hostname);
  return raw.replace(/\s*[\|–—-]\s*(?:API Reference|Documentation|Docs).*$/i, '').trim().slice(0, 80) || pageUrl.hostname;
}

function shouldSkipDocPath(pathname: string): boolean {
  const segments = pathname.toLowerCase().split('/').filter(Boolean);
  if (!segments.length) return true;
  const last = segments[segments.length - 1].replace(/\.(?:md|html?)$/i, '');
  if (SKIP_LEAF_SEGMENTS.has(last)) return true;
  if (/\.(?:css|js|png|jpe?g|svg|ico|woff2?|pdf|xml|txt)$/i.test(last)) return true;
  return false;
}

function isUnderPrefix(candidatePath: string, prefixPath: string): boolean {
  const cleanCand = candidatePath.replace(/\/+$/, '') || '/';
  const cleanPref = prefixPath.replace(/\/+$/, '') || '/';
  if (cleanCand === cleanPref) return false;
  if (cleanPref === '/') return cleanCand.length > 1;
  return cleanCand.startsWith(cleanPref + '/');
}

/**
 * Extrai árvore de seções e páginas filhas same-origin de portais de documentação HTML
 * (ex.: Stripe Docs `window.__INITIAL_STATE__.navigation`, Docusaurus, GitBook, docs HTML genéricos).
 */
export function extractChildDocsFromHtml(html: string, pageUrl: URL, baseOrigin: string): ExtractedDocsTree {
  const siteTitle = extractSiteTitle(html, pageUrl);
  const prefix = pageUrl.pathname.replace(/\/+$/, '') || '/';
  const prefixSegments = prefix.split('/').filter(Boolean);
  const groupsPrefix = prefixSegments.length >= 2 ? `/${prefixSegments[0]}` : prefix;
  const groups: DiscoveredDocGroup[] = [];
  const childPages: DiscoveredChildPage[] = [];
  const seenGroups = new Set<string>();
  const seenPages = new Set<string>();

  const addGroup = (rawHref: string, label: string, childCount: number) => {
    try {
      const resolved = new URL(rawHref, pageUrl);
      if (resolved.origin !== baseOrigin) return;
      resolved.hash = '';
      resolved.search = '';
      if (!isUnderPrefix(resolved.pathname, groupsPrefix)) return;
      if (shouldSkipDocPath(resolved.pathname)) return;
      const key = resolved.toString();
      if (seenGroups.has(key)) return;
      seenGroups.add(key);
      groups.push({ url: resolved, label: label.trim().slice(0, 80) || resolved.pathname, childCount });
    } catch {
      // ignora URL inválida
    }
  };

  const addChild = (rawHref: string, title: string, group?: string) => {
    try {
      const resolved = new URL(rawHref, pageUrl);
      if (resolved.origin !== baseOrigin) return;
      resolved.hash = '';
      resolved.search = '';
      if (!isUnderPrefix(resolved.pathname, prefix)) return;
      if (shouldSkipDocPath(resolved.pathname)) return;
      const key = resolved.toString();
      if (seenPages.has(key)) return;
      seenPages.add(key);
      childPages.push({ url: resolved, title: title.trim().slice(0, 80), group: group?.trim().slice(0, 60) });
    } catch {
      // ignora URL inválida
    }
  };

  // 1. Árvore de navegação embarcada (ex.: Stripe Docs window.__INITIAL_STATE__.navigation)
  const initStateMatch = html.match(/window\.__INITIAL_STATE__\s*=\s*\{/);
  if (initStateMatch && initStateMatch.index !== undefined) {
    const braceIdx = initStateMatch.index + initStateMatch[0].length - 1;
    const rawJson = extractBalancedObject(html, braceIdx);
    if (rawJson) {
      try {
        const state = JSON.parse(rawJson) as Record<string, unknown>;
        const walkNav = (node: unknown, groupStack: string[]) => {
          if (!node || typeof node !== 'object') return;
          if (Array.isArray(node)) {
            for (const item of node) walkNav(item, groupStack);
            return;
          }
          const rec = node as Record<string, unknown>;
          const label = typeof rec.text === 'string' ? rec.text : typeof rec.title === 'string' ? rec.title : '';
          const href = typeof rec.href === 'string' ? rec.href : typeof rec.url === 'string' ? rec.url : '';
          const children = Array.isArray(rec.children) ? rec.children : [];
          const nextStack = label ? [...groupStack, label] : groupStack;
          const cleanHrefPath = href ? href.split(/[?#]/)[0] : '';

          if (cleanHrefPath && children.length > 0 && isUnderPrefix(cleanHrefPath, groupsPrefix)) {
            const nonSkippedChildren = children.filter((c) => {
              if (!c || typeof c !== 'object') return false;
              const ch = (c as Record<string, unknown>).href;
              return typeof ch === 'string' && !shouldSkipDocPath(ch.split(/[?#]/)[0]);
            });
            if (nonSkippedChildren.length > 0) {
              addGroup(href, label, nonSkippedChildren.length);
            }
          } else if (cleanHrefPath && children.length === 0 && isUnderPrefix(cleanHrefPath, prefix)) {
            addChild(href, label, groupStack[groupStack.length - 1]);
          }

          if (children.length > 0) {
            walkNav(children, nextStack);
          } else {
            for (const [k, v] of Object.entries(rec)) {
              if (k !== 'children' && v && typeof v === 'object') walkNav(v, nextStack);
            }
          }
        };
        if (state.navigation) walkNav(state.navigation, []);
      } catch {
        // fallback para links <a>
      }
    }
  }

  // 2. Fallback genérico: links <a href="..."> sob o mesmo prefixo de URL
  if (!childPages.length) {
    for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      const href = m[1].trim();
      const text = stripHtmlTags(m[2]);
      if (!href || /^(?:javascript|mailto|tel):/i.test(href)) continue;
      addChild(href, text);
    }
  }

  return { siteTitle, groups, childPages };
}

/** Normaliza placeholders de path variados ({{ID}}, :id, <id>) para `{id}`. */
function normalizeDocPathPlaceholders(rawPath: string): string {
  return rawPath
    .replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g, (_m, k: string) => `{${k.toLowerCase()}}`)
    .replace(/\/:([A-Za-z0-9_.-]+)/g, '/{$1}')
    .replace(/\/<([A-Za-z0-9_.-]+)>/g, '/{$1}');
}

interface ParsedCurl {
  method: HttpMethod;
  rawUrl: string;
  headers: { name: string; value: string }[];
  isGetFlag: boolean;
  isBasicAuth: boolean;
  jsonBody: unknown | undefined;
  formFields: { key: string; value: string }[];
}

/** Tokeniza um comando curl multi-linha (suporta aspas simples, duplas e continuations `\`). */
function tokenizeCurl(cmd: string): string[] {
  const flat = cmd.replace(/\\\r?\n/g, ' ').trim();
  const tokens: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let escaped = false;

  for (let i = 0; i < flat.length; i++) {
    const ch = flat[i];
    if (quote) {
      if (escaped) {
        cur += ch;
        escaped = false;
      } else if (ch === '\\' && quote === '"') {
        escaped = true;
      } else if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur.length) {
        tokens.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur.length) tokens.push(cur);
  return tokens;
}

function parseCurlBlock(block: string): ParsedCurl | null {
  const curlStart = block.search(/\bcurl\s+/i);
  if (curlStart < 0) return null;
  const tokens = tokenizeCurl(block.slice(curlStart));
  if (!tokens.length || tokens[0].toLowerCase() !== 'curl') return null;

  let explicitMethod: HttpMethod | null = null;
  let isGetFlag = false;
  let isBasicAuth = false;
  let rawUrl = '';
  const headers: { name: string; value: string }[] = [];
  let jsonBody: unknown | undefined;
  const formFields: { key: string; value: string }[] = [];
  let hasData = false;

  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    const next = tokens[i + 1];

    if (tok === '-X' || tok === '--request') {
      if (next) {
        const up = next.toUpperCase() as HttpMethod;
        if (HTTP_METHODS.includes(up)) explicitMethod = up;
        i++;
      }
      continue;
    }
    if (tok === '-G' || tok === '--get') {
      isGetFlag = true;
      continue;
    }
    if (tok === '--url') {
      if (next && /^https?:\/\//i.test(next)) {
        rawUrl = next;
        i++;
      }
      continue;
    }
    if (tok === '-u' || tok === '--user') {
      isBasicAuth = true;
      if (next) i++;
      continue;
    }
    if (tok === '-H' || tok === '--header') {
      if (next) {
        const colon = next.indexOf(':');
        if (colon > 0) {
          headers.push({ name: next.slice(0, colon).trim(), value: next.slice(colon + 1).trim() });
        }
        i++;
      }
      continue;
    }
    if (tok === '--json' || tok === '-d' || tok === '--data' || tok === '--data-raw' || tok === '--data-binary' || tok === '--data-urlencode') {
      if (next !== undefined) {
        hasData = true;
        const val = next.trim();
        if (tok === '--json' || val.startsWith('{') || val.startsWith('[')) {
          try {
            jsonBody = JSON.parse(val);
          } catch {
            // JSON de exemplo com comentários ou inválido
          }
        } else {
          const eq = val.indexOf('=');
          if (eq > 0) {
            formFields.push({ key: val.slice(0, eq).trim(), value: val.slice(eq + 1).trim() });
          }
        }
        i++;
      }
      continue;
    }
    if (!tok.startsWith('-') && /^https?:\/\//i.test(tok) && !rawUrl) {
      rawUrl = tok;
    }
  }

  if (!rawUrl) return null;
  const method: HttpMethod = explicitMethod ?? (isGetFlag ? 'GET' : hasData ? 'POST' : 'GET');
  return { method, rawUrl, headers, isGetFlag, isBasicAuth, jsonBody, formFields };
}

interface ParsedDocParam {
  name: string;
  type: 'string' | 'number' | 'integer' | 'boolean' | 'object' | 'array';
  required: boolean;
  description: string;
}

function mapDocParamType(raw: string): ParsedDocParam['type'] {
  const lower = raw.toLowerCase();
  if (lower.includes('int')) return 'integer';
  if (lower.includes('num') || lower.includes('float') || lower.includes('decimal')) return 'number';
  if (lower.includes('bool')) return 'boolean';
  if (lower.includes('array') || lower.includes('list')) return 'array';
  if (lower.includes('object') || lower.includes('hash') || lower.includes('map')) return 'object';
  return 'string';
}

/** Extrai parâmetros documentados em seções Markdown `## Parameters` (Stripe, ReadMe, Mintlify, etc.). */
function extractMarkdownParams(markdown: string): ParsedDocParam[] {
  const sectionMatch = markdown.match(/##\s+(?:Parameters|Query Parameters|Body Parameters|Request Parameters)[\s\S]*?(?=\n##\s+|$)/i);
  if (!sectionMatch) return [];
  const section = sectionMatch[0];
  const params: ParsedDocParam[] = [];
  const seen = new Set<string>();

  // Casa `- `name` (type, required/optional)` ou `- [`name`](url) (type, optional)`
  const re = /^[*-]\s+(?:\[`([A-Za-z0-9_.\-\[\]]+)`\]\([^)]+\)|`([A-Za-z0-9_.\-\[\]]+)`)\s*(?:\(([^)]+)\))?(?:[ \t]*\n[ \t]+([^\n]+))?/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(section)) !== null && params.length < 40) {
    const name = (m[1] || m[2] || '').trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const meta = m[3] ?? '';
    const desc = (m[4] ?? '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*`]/g, '').trim().slice(0, 240);
    const required = /\brequired\b/i.test(meta) && !/\brequired if\b|\bconditionally required\b/i.test(meta);
    params.push({
      name,
      type: mapDocParamType(meta),
      required,
      description: desc,
    });
  }
  return params;
}

function extractResponseSample(markdown: string): { schema: Record<string, unknown> | null; sampleId?: string } {
  const respSection = markdown.match(/#{2,4}\s+(?:Response|Returns|Example Response)[\s\S]*?```(?:json)?\s*\n([\s\S]*?)```/i);
  const rawJson = respSection?.[1] ?? markdown.match(/```json\s*\n([\s\S]*?)```/i)?.[1];
  if (!rawJson) return { schema: null };
  try {
    const parsed = JSON.parse(rawJson.trim()) as unknown;
    const sampleId =
      parsed && typeof parsed === 'object' && !Array.isArray(parsed) && typeof (parsed as Record<string, unknown>).id === 'string'
        ? String((parsed as Record<string, unknown>).id)
        : undefined;
    return { schema: inferSchemaFromSample(parsed), sampleId };
  } catch {
    return { schema: null };
  }
}

/** Converte HTML simples de página de documentação em Markdown aproximado para reuso do extrator. */
function htmlDocToPseudoMarkdown(html: string): string {
  const parts: string[] = [];
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  if (h1) parts.push(`# ${stripHtmlTags(h1)}`);
  const p = html.match(/<h1[^>]*>[\s\S]*?<\/h1>\s*<p[^>]*>([\s\S]*?)<\/p>/i)?.[1];
  if (p) parts.push(stripHtmlTags(p));

  for (const m of html.matchAll(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi)) {
    const text = stripHtmlTags(m[1]);
    if (/\bcurl\s+/i.test(text)) parts.push('```curl\n' + text + '\n```');
    else if (/^\s*[\[{]/.test(text)) parts.push('### Response\n```json\n' + text + '\n```');
  }
  return parts.join('\n\n');
}

/**
 * Extrai 1 endpoint REST estruturado de uma página de documentação (Markdown `.md` ou HTML)
 * contendo exemplo `curl` ou assinatura HTTP, parâmetros e exemplo de resposta JSON.
 */
export function parseEndpointFromDocContent(
  rawContent: string,
  _pageUrl: string,
  fallbackTitle?: string,
  groupTag?: string,
): ParsedDocEndpoint | null {
  const isHtml = /^\s*<(?:!doctype|html|head|body)/i.test(rawContent);
  const md = isHtml ? htmlDocToPseudoMarkdown(rawContent) : rawContent;

  const titleMatch = md.match(/^#\s+(.+)$/m);
  const name = (titleMatch?.[1]?.trim() || fallbackTitle || '').replace(/[*`]/g, '').slice(0, 80);

  // Primeiro parágrafo descritivo após o título
  let description = '';
  if (titleMatch && titleMatch.index !== undefined) {
    const afterTitle = md.slice(titleMatch.index + titleMatch[0].length).trim();
    const firstPara = afterTitle.split(/\n\s*\n/)[0] ?? '';
    if (firstPara && !firstPara.startsWith('#') && !firstPara.startsWith('```')) {
      description = firstPara.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 600);
    }
  }

  // 1. Extrair bloco curl (preferencialmente na seção ## Request)
  const requestSection = md.match(/##\s+Request[\s\S]*?(?=\n##\s+|$)/i)?.[0] ?? md;
  let parsedCurl: ParsedCurl | null = null;
  for (const m of requestSection.matchAll(/```(?:curl|bash|sh|shell)?\s*\n([\s\S]*?)```/gi)) {
    const candidate = parseCurlBlock(m[1]);
    if (candidate) {
      parsedCurl = candidate;
      break;
    }
  }

  // Fallback: assinatura explícita `METHOD https://...`
  let method: HttpMethod;
  let rawEndpointUrl: string;
  const warnings: string[] = [];
  const authSchemes: DetectedAuthScheme[] = [];

  if (parsedCurl) {
    method = parsedCurl.method;
    rawEndpointUrl = parsedCurl.rawUrl;

    if (parsedCurl.isBasicAuth) {
      authSchemes.push({
        key: 'basic',
        scheme: 'basic',
        headerName: 'Authorization',
        prefix: 'Basic ',
        label: 'Basic Auth (Authorization)',
      });
    }
    for (const h of parsedCurl.headers) {
      const lower = h.name.toLowerCase();
      if (lower === 'authorization') {
        const isBearer = /^bearer\b/i.test(h.value);
        authSchemes.push({
          key: isBearer ? 'bearer' : 'authorization',
          scheme: isBearer ? 'bearer' : 'other',
          headerName: 'Authorization',
          prefix: isBearer ? 'Bearer ' : undefined,
          label: isBearer ? 'Bearer Token (Authorization)' : 'Authorization',
        });
      } else if (/^(?:x-api-key|api-key|x-auth-token)$/i.test(h.name)) {
        authSchemes.push({
          key: lower,
          scheme: 'apiKey',
          headerName: h.name,
          label: `API Key (${h.name})`,
        });
      }
    }
  } else {
    const sigMatch = md.match(/\b(GET|POST|PUT|PATCH|DELETE)\s+(https?:\/\/[^\s`"'<>]+)/);
    if (!sigMatch) return null;
    method = sigMatch[1] as HttpMethod;
    rawEndpointUrl = sigMatch[2];
  }

  // Separar origin e path, normalizando placeholders {{VAR}} / :var / <var>
  const [urlNoQuery, queryStr] = rawEndpointUrl.split('?');
  const schemeIdx = urlNoQuery.indexOf('://');
  if (schemeIdx < 0) return null;
  const slashIdx = urlNoQuery.indexOf('/', schemeIdx + 3);
  const originPart = slashIdx >= 0 ? urlNoQuery.slice(0, slashIdx) : urlNoQuery;
  const rawPath = slashIdx >= 0 ? urlNoQuery.slice(slashIdx) : '/';
  let parsedOrigin: string;
  try {
    const u = new URL(originPart);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    parsedOrigin = u.origin;
  } catch {
    return null;
  }

  const { schema: outputSchema, sampleId } = extractResponseSample(md);

  // Normaliza placeholders ({{VAR}}, :var, <var>) e IDs de exemplo literais (ex.: accttok_61RS..., cus_Nffr...) para `{id}`
  const normalizedPath = normalizeDocPathPlaceholders(rawPath)
    .split('/')
    .map((seg, idx) => {
      if (idx === 0 || !seg || /^\{[^}]+\}$/.test(seg)) return seg;
      if (sampleId && sampleId.length >= 8 && seg === sampleId) return '{id}';
      if (/^[a-z]{2,12}_[A-Za-z0-9]{12,}$/.test(seg)) return '{id}';
      return seg;
    })
    .join('/');

  const urlParams: UrlParamMapping[] = [];
  const pathParamNames = new Set<string>();

  for (const m of normalizedPath.matchAll(/\{([A-Za-z0-9_.\-]+)\}/g)) {
    const ph = m[1];
    if (pathParamNames.has(ph)) continue;
    pathParamNames.add(ph);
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

  const seenQuery = new Set<string>();
  const addQueryParam = (pName: string, type: UrlParamMapping['type'] = 'string', required = false, desc = '') => {
    if (!/^[A-Za-z0-9_.\-\[\]]+$/.test(pName)) return;
    if (seenQuery.has(pName)) {
      const existing = urlParams.find((u) => u.in === 'query' && u.name === pName);
      if (existing) existing.multiple = true;
      return;
    }
    seenQuery.add(pName);
    urlParams.push({
      name: pName,
      in: 'query',
      sourceKey: '',
      type,
      multiple: pName.endsWith('[]'),
      description: desc,
      required,
      defaultValue: '',
    });
  };

  if (queryStr) {
    for (const pair of queryStr.split('&')) {
      const [k] = pair.split('=');
      if (k) addQueryParam(decodeURIComponent(k).trim());
    }
  }
  if (parsedCurl?.isGetFlag) {
    for (const f of parsedCurl.formFields) addQueryParam(f.key);
  }

  // Extrair parâmetros da seção ## Parameters
  const docParams = extractMarkdownParams(md);
  let inputSchema: Record<string, unknown> | null = null;

  // Se o path tem um único parâmetro `*_id` (ex.: `{customer_id}`) e a doc documenta `id`, associar ao path param em vez de duplicar
  const singleIdPathParam =
    urlParams.filter((u) => u.in === 'path').length === 1 && urlParams[0]?.in === 'path' && /(?:^|_)id$/i.test(urlParams[0].name)
      ? urlParams[0]
      : null;

  const matchPathParam = (paramName: string): UrlParamMapping | undefined => {
    const direct = urlParams.find((u) => u.in === 'path' && u.name === paramName);
    if (direct) return direct;
    if (paramName === 'id' && singleIdPathParam) return singleIdPathParam;
    return undefined;
  };

  if (method === 'GET') {
    for (const dp of docParams) {
      const matchedPath = matchPathParam(dp.name);
      if (matchedPath) {
        if (dp.description && !matchedPath.description) matchedPath.description = dp.description;
      } else if (dp.type !== 'object' && dp.type !== 'array') {
        addQueryParam(dp.name, dp.type, dp.required, dp.description);
      }
    }
  } else {
    if (parsedCurl?.jsonBody !== undefined) {
      inputSchema = inferSchemaFromSample(parsedCurl.jsonBody);
    }
    const bodyParams: ParsedDocParam[] = [];
    for (const dp of docParams) {
      const matchedPath = matchPathParam(dp.name);
      if (matchedPath) {
        if (dp.description && !matchedPath.description) matchedPath.description = dp.description;
      } else {
        bodyParams.push(dp);
      }
    }
    if (bodyParams.length > 0) {
      const properties: Record<string, unknown> =
        inputSchema && typeof inputSchema.properties === 'object' && inputSchema.properties !== null
          ? { ...(inputSchema.properties as Record<string, unknown>) }
          : {};
      const required = new Set<string>(Array.isArray(inputSchema?.required) ? (inputSchema.required as string[]) : []);
      for (const bp of bodyParams) {
        if (!(bp.name in properties)) {
          properties[bp.name] = { type: bp.type, ...(bp.description ? { description: bp.description } : {}) };
        }
        if (bp.required) required.add(bp.name);
      }
      inputSchema = {
        type: 'object',
        properties,
        ...(required.size ? { required: [...required] } : {}),
      };
    } else if (!inputSchema && parsedCurl && parsedCurl.formFields.length > 0) {
      const properties: Record<string, unknown> = {};
      for (const f of parsedCurl.formFields) {
        const rootKey = f.key.split('[')[0];
        if (rootKey) properties[rootKey] = { type: 'string' };
      }
      if (Object.keys(properties).length) inputSchema = { type: 'object', properties };
    }

    if (parsedCurl && parsedCurl.formFields.length > 0 && parsedCurl.jsonBody === undefined) {
      warnings.push('Exemplo da doc usa parâmetros form-urlencoded (-d); confira Content-Type se a API não aceitar JSON.');
    }
  }

  return {
    method,
    fullUrl: `${parsedOrigin}${normalizedPath}`,
    origin: parsedOrigin,
    path: normalizedPath,
    name: name || `${method} ${normalizedPath}`,
    description,
    tags: groupTag ? [groupTag] : [],
    urlParams: normalizeUrlParams(urlParams),
    inputSchema,
    outputSchema,
    authSchemes,
    warnings,
  };
}

/** Constrói um `ApiImportPreview` padrão a partir dos endpoints extraídos de páginas de documentação filhas. */
export function buildPreviewFromCrawledEndpoints(args: {
  siteTitle: string;
  docsUrl: string;
  endpoints: ParsedDocEndpoint[];
  groups: DiscoveredDocGroup[];
  totalChildPages: number;
  crawledCount: number;
  frameworkLabel?: string;
}): ApiImportPreview {
  const originCounts = new Map<string, number>();
  for (const ep of args.endpoints) {
    originCounts.set(ep.origin, (originCounts.get(ep.origin) ?? 0) + 1);
  }
  const servers = [...originCounts.entries()].sort((a, b) => b[1] - a[1]).map(([o]) => o);
  const primaryOrigin = servers[0] ?? '';

  const usedSlugs = new Set<string>();
  const authMap = new Map<string, DetectedAuthScheme>();
  const operations: ImportedOperationPreview[] = [];

  for (const ep of args.endpoints) {
    for (const a of ep.authSchemes) {
      if (!authMap.has(a.key)) authMap.set(a.key, a);
    }

    const baseSlug = toPlugwaySlug(ep.name || `${ep.method}-${ep.path}`, 'endpoint');
    let slug = baseSlug;
    let i = 2;
    while (usedSlugs.has(slug)) {
      const suffix = `-${i++}`;
      slug = `${baseSlug.slice(0, 40 - suffix.length).replace(/-+$/, '')}${suffix}`;
    }
    usedSlugs.add(slug);

    const pathOrFull = ep.origin === primaryOrigin ? ep.path : ep.fullUrl;
    operations.push({
      key: `${ep.method}:${ep.fullUrl}:${operations.length}`,
      slug,
      name: ep.name,
      description: ep.description,
      method: ep.method,
      path: pathOrFull,
      tags: ep.tags,
      urlParams: ep.urlParams,
      suggestedHeaders: [],
      inputSchema: ep.inputSchema,
      outputSchema: ep.outputSchema,
      compatible: true,
      warnings: ep.warnings,
    });
  }

  const warnings: string[] = [];
  if (args.totalChildPages > args.crawledCount) {
    warnings.push(
      `Portal grande: analisadas as primeiras ${args.crawledCount} de ${args.totalChildPages} páginas filhas. Use o seletor de seções acima para importar qualquer recurso específico completo (ex.: Customers, Charges, Payment Intents).`,
    );
  }

  const discoveredSpecs: DiscoveredSpecRef[] | undefined =
    args.groups.length > 1
      ? args.groups.slice(0, 200).map((g) => ({
          url: g.url.toString(),
          label: `${g.label} (${g.childCount})`,
        }))
      : undefined;

  return {
    detectedFormat: 'docs',
    detectedFramework: args.frameworkLabel ?? 'Documentação HTML/Markdown (páginas filhas)',
    specUrl: args.docsUrl,
    ...(discoveredSpecs ? { discoveredSpecs } : {}),
    serviceSuggestion: {
      name: args.siteTitle,
      slug: toPlugwaySlug(args.siteTitle, 'api-docs'),
      description: `Endpoints extraídos automaticamente da documentação em ${args.docsUrl}`,
      baseUrl: primaryOrigin,
      docsUrl: args.docsUrl,
      sourceFormat: 'docs',
    },
    servers,
    authSchemes: [...authMap.values()],
    operations,
    warnings,
    summary: {
      total: operations.length,
      compatible: operations.length,
      incompatible: 0,
      truncated: args.totalChildPages > args.crawledCount,
    },
  };
}
