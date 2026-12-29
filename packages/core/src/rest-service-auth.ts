import { createHash, createHmac } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { decryptJson, encryptJson, randomToken, safeEqual } from './crypto';
import { prisma, type HttpMethod, type RestService, type RestServiceAuthType } from './db';
import { env } from './env';
import { NetworkPolicyError, parsePublicUrl } from './net';
import { isOmieCredentialField } from './omie-rest';
import { assertRedirectOrigin, isSensitiveHeader, pinnedHttpRequest } from './pinned-http';
import { prepareRestReferences } from './rest-references';
import { abortable, containsSensitive, sensitiveVariants } from './rest-safety';
import { applyInstanceHeaders, decryptEndpointHeaders, isInstanceDestination, parseUrlParams, type RestHeaderSecret } from './rest';

export const REST_SERVICE_AUTH_TYPES = [
  'none',
  'bearer_token',
  'oauth2_client_credentials',
  'oauth2_authorization_code',
  'custom_token',
] as const;

export const REST_SERVICE_OAUTH_CALLBACK_PATH = '/api/rest-services/oauth/callback';

const STATE_TTL_MS = 15 * 60_000;
const AUTH_FETCH_TIMEOUT_MS = 15_000;
const MAX_AUTH_RESPONSE_BYTES = 512 * 1024;
const MAX_AUTH_REDIRECTS = 3;
const FORBIDDEN_PATH_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export interface ServiceAuthInjectionConfig {
  headerName: string;
  tokenPrefix: string;
  refreshMarginSec: number;
  retryOn401: boolean;
  retryOn403: boolean;
}

export interface BearerTokenAuthConfig {
  type: 'bearer_token';
  token: string;
  headerName: string;
  tokenPrefix: string;
}

export interface ClientCredentialsAuthConfig extends ServiceAuthInjectionConfig {
  type: 'oauth2_client_credentials';
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  scope: string;
  audience: string;
  clientAuthMethod: 'body' | 'basic';
  extraParams: Record<string, string>;
  tokenPath: string;
  expiresInPath: string;
  fallbackTtlSec: number;
}

export interface AuthorizationCodeAuthConfig extends ServiceAuthInjectionConfig {
  type: 'oauth2_authorization_code';
  authorizationUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  scopes: string;
  usePkce: boolean;
  clientAuthMethod: 'body' | 'basic';
  extraAuthParams: Record<string, string>;
  tokenPath: string;
  refreshTokenPath: string;
  expiresInPath: string;
  fallbackTtlSec: number;
}

export interface CustomTokenHeader {
  name: string;
  value: string;
  secret: boolean;
}

export interface CustomTokenAuthConfig extends ServiceAuthInjectionConfig {
  type: 'custom_token';
  source: 'endpoint' | 'direct';
  authEndpointId?: string;
  requestBody?: string;
  tokenUrl?: string;
  method: HttpMethod;
  headers: CustomTokenHeader[];
  bodyFormat: 'json' | 'form' | 'none';
  body: string;
  tokenPath: string;
  expiresInPath: string;
  expiresAtPath: string;
  fallbackTtlSec: number;
}

export type RestServiceAuthConfig =
  | { type: 'none' }
  | BearerTokenAuthConfig
  | ClientCredentialsAuthConfig
  | AuthorizationCodeAuthConfig
  | CustomTokenAuthConfig;

export interface StoredServiceAuthToken {
  accessToken: string;
  refreshToken?: string;
  tokenType?: string;
  obtainedAt: number;
  expiresAt: number | null;
}

export interface ResolvedServiceAuth {
  headerName: string;
  headerValue: string;
  secretValue: string;
  fromCache: boolean;
  retryOn401: boolean;
  retryOn403: boolean;
  expiresAt: number | null;
}

export class RestServiceAuthError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly needsReconnect = false,
  ) {
    super(message);
  }
}

export function encryptServiceAuthConfig(cfg: RestServiceAuthConfig): string {
  return encryptJson(cfg);
}

export function decryptServiceAuthConfig(raw: string | null | undefined): RestServiceAuthConfig {
  if (!raw) return { type: 'none' };
  const parsed = decryptJson<RestServiceAuthConfig | null>(raw, null);
  if (!parsed || typeof parsed !== 'object' || !('type' in parsed)) return { type: 'none' };
  return parsed;
}

export function encryptServiceAuthToken(token: StoredServiceAuthToken): string {
  return encryptJson(token);
}

export function decryptServiceAuthToken(raw: string | null | undefined): StoredServiceAuthToken | null {
  if (!raw) return null;
  const parsed = decryptJson<StoredServiceAuthToken | null>(raw, null);
  if (!parsed || typeof parsed !== 'object' || typeof parsed.accessToken !== 'string' || !parsed.accessToken) return null;
  return parsed;
}

/** Extrai valor de um objeto JSON usando caminho pontilhado seguro (ex.: `data.auth.access_token` ou `items[0].token`). */
export function extractJsonPath(data: unknown, rawPath: string): unknown {
  const path = rawPath.trim();
  if (!path) return undefined;
  const tokens = path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .map((s) => s.trim())
    .filter(Boolean);
  let cur: unknown = data;
  for (const tok of tokens) {
    if (FORBIDDEN_PATH_KEYS.has(tok)) return undefined;
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(tok);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) return undefined;
      cur = cur[idx];
    } else {
      const rec = cur as Record<string, unknown>;
      if (!Object.prototype.hasOwnProperty.call(rec, tok)) return undefined;
      cur = rec[tok];
    }
  }
  return cur;
}

/** Tenta ler a claim `exp` de um JWT padrão (header.payload.sig) sem validar assinatura. */
function tryDecodeJwtExpMs(token: string): number | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const json = Buffer.from(parts[1], 'base64url').toString('utf8');
    const payload = JSON.parse(json) as Record<string, unknown>;
    if (typeof payload.exp === 'number' && Number.isFinite(payload.exp) && payload.exp > 1_000_000_000) {
      return payload.exp * 1000;
    }
  } catch {
    // não é JWT
  }
  return null;
}

/** Calcula timestamp `expiresAt` em ms a partir de expires_in, expires_at, JWT exp ou TTL padrão. */
export function computeTokenExpiresAt(
  payload: unknown,
  accessToken: string,
  expiresInPath: string,
  expiresAtPath: string,
  fallbackTtlSec: number,
  nowMs = Date.now(),
): number | null {
  if (expiresInPath.trim()) {
    const rawIn = extractJsonPath(payload, expiresInPath);
    const secs = typeof rawIn === 'number' ? rawIn : typeof rawIn === 'string' && /^\d+(?:\.\d+)?$/.test(rawIn.trim()) ? Number(rawIn.trim()) : NaN;
    if (Number.isFinite(secs) && secs > 0) {
      const bounded = Math.max(5, Math.min(secs, 365 * 86400));
      return nowMs + Math.round(bounded * 1000);
    }
  }

  if (expiresAtPath.trim()) {
    const rawAt = extractJsonPath(payload, expiresAtPath);
    if (typeof rawAt === 'number' && Number.isFinite(rawAt) && rawAt > 0) {
      return rawAt < 1e12 ? Math.round(rawAt * 1000) : Math.round(rawAt);
    }
    if (typeof rawAt === 'string' && rawAt.trim()) {
      const num = /^\d+$/.test(rawAt.trim()) ? Number(rawAt.trim()) : NaN;
      if (Number.isFinite(num) && num > 0) {
        return num < 1e12 ? Math.round(num * 1000) : Math.round(num);
      }
      const parsedDate = Date.parse(rawAt.trim());
      if (Number.isFinite(parsedDate) && parsedDate > 0) return parsedDate;
    }
  }

  const jwtExp = tryDecodeJwtExpMs(accessToken);
  if (jwtExp && jwtExp > nowMs) return jwtExp;

  if (fallbackTtlSec > 0) {
    return nowMs + Math.min(fallbackTtlSec, 365 * 86400) * 1000;
  }
  return null;
}

/** Mascara a configuração e o estado de autenticação do serviço para retorno seguro via DTO (zero segredos). */
export function maskRestServiceAuth(svc: Pick<
  RestService,
  'authType' | 'authConfig' | 'authToken' | 'authTokenExpiresAt' | 'authStatus' | 'authLastError' | 'authUpdatedAt'
>) {
  const cfg = decryptServiceAuthConfig(svc.authConfig);
  const tok = decryptServiceAuthToken(svc.authToken);
  const expiresAt = svc.authTokenExpiresAt?.toISOString() ?? (tok?.expiresAt ? new Date(tok.expiresAt).toISOString() : null);
  const expired = Boolean(expiresAt && Date.parse(expiresAt) <= Date.now());
  const effectiveStatus =
    svc.authType === 'none'
      ? 'idle'
      : cfg.type === 'bearer_token'
        ? cfg.token
          ? 'active'
          : 'idle'
        : svc.authStatus === 'active' && expired
          ? 'expired'
          : svc.authStatus;

  let maskedConfig: Record<string, unknown> | null = null;
  let headerName = 'Authorization';
  let tokenPrefix = 'Bearer ';

  if (cfg.type === 'bearer_token') {
    headerName = cfg.headerName;
    tokenPrefix = cfg.tokenPrefix;
    maskedConfig = {
      type: cfg.type,
      hasToken: Boolean(cfg.token),
      headerName: cfg.headerName,
      tokenPrefix: cfg.tokenPrefix,
    };
  } else if (cfg.type === 'oauth2_client_credentials') {
    headerName = cfg.headerName;
    tokenPrefix = cfg.tokenPrefix;
    maskedConfig = {
      type: cfg.type,
      tokenUrl: cfg.tokenUrl,
      clientId: cfg.clientId,
      hasClientSecret: Boolean(cfg.clientSecret),
      scope: cfg.scope,
      audience: cfg.audience,
      clientAuthMethod: cfg.clientAuthMethod,
      extraParams: cfg.extraParams,
      tokenPath: cfg.tokenPath,
      expiresInPath: cfg.expiresInPath,
      fallbackTtlSec: cfg.fallbackTtlSec,
      headerName: cfg.headerName,
      tokenPrefix: cfg.tokenPrefix,
      refreshMarginSec: cfg.refreshMarginSec,
      retryOn401: cfg.retryOn401,
      retryOn403: cfg.retryOn403,
    };
  } else if (cfg.type === 'oauth2_authorization_code') {
    headerName = cfg.headerName;
    tokenPrefix = cfg.tokenPrefix;
    maskedConfig = {
      type: cfg.type,
      authorizationUrl: cfg.authorizationUrl,
      tokenUrl: cfg.tokenUrl,
      clientId: cfg.clientId,
      hasClientSecret: Boolean(cfg.clientSecret),
      scopes: cfg.scopes,
      usePkce: cfg.usePkce,
      clientAuthMethod: cfg.clientAuthMethod,
      extraAuthParams: cfg.extraAuthParams,
      tokenPath: cfg.tokenPath,
      refreshTokenPath: cfg.refreshTokenPath,
      expiresInPath: cfg.expiresInPath,
      fallbackTtlSec: cfg.fallbackTtlSec,
      headerName: cfg.headerName,
      tokenPrefix: cfg.tokenPrefix,
      refreshMarginSec: cfg.refreshMarginSec,
      retryOn401: cfg.retryOn401,
      retryOn403: cfg.retryOn403,
    };
  } else if (cfg.type === 'custom_token') {
    headerName = cfg.headerName;
    tokenPrefix = cfg.tokenPrefix;
    maskedConfig = {
      type: cfg.type,
      source: cfg.source,
      authEndpointId: cfg.authEndpointId ?? null,
      hasRequestBody: Boolean(cfg.requestBody?.trim()),
      tokenUrl: cfg.tokenUrl ?? '',
      method: cfg.method,
      headers: cfg.headers.map((h) => ({
        name: h.name,
        value: h.secret ? null : h.value,
        secret: h.secret,
        valueSet: Boolean(h.value),
      })),
      bodyFormat: cfg.bodyFormat,
      hasBody: Boolean(cfg.body?.trim()),
      tokenPath: cfg.tokenPath,
      expiresInPath: cfg.expiresInPath,
      expiresAtPath: cfg.expiresAtPath,
      fallbackTtlSec: cfg.fallbackTtlSec,
      headerName: cfg.headerName,
      tokenPrefix: cfg.tokenPrefix,
      refreshMarginSec: cfg.refreshMarginSec,
      retryOn401: cfg.retryOn401,
      retryOn403: cfg.retryOn403,
    };
  }

  return {
    type: svc.authType as RestServiceAuthType,
    status: effectiveStatus,
    headerName,
    tokenPrefix,
    hasToken: cfg.type === 'bearer_token' ? Boolean(cfg.token) : Boolean(tok?.accessToken),
    hasRefreshToken: Boolean(tok?.refreshToken),
    expiresAt: cfg.type === 'bearer_token' ? null : expiresAt,
    updatedAt: svc.authUpdatedAt?.toISOString() ?? null,
    lastError: svc.authLastError ?? null,
    callbackUrl: env.appUrl + REST_SERVICE_OAUTH_CALLBACK_PATH,
    config: maskedConfig,
  };
}

// ------------------------------------------------------------------ OAuth2 State & PKCE

function serviceStateMac(payload: string) {
  return createHmac('sha256', `${env.encryptionKey}:rest-service-oauth-state`).update(payload).digest('base64url');
}

export function signServiceOAuthState(serviceId: string, userId: string, nonce: string): string {
  const payload = `${serviceId}.${userId}.${Date.now() + STATE_TTL_MS}.${nonce}`;
  return `${payload}.${serviceStateMac(payload)}`;
}

export function verifyServiceOAuthState(state: string): { serviceId: string; userId: string; nonce: string } | null {
  const parts = state.split('.');
  if (parts.length !== 5) return null;
  const [serviceId, userId, exp, nonce, mac] = parts;
  if (!safeEqual(mac, serviceStateMac(parts.slice(0, 4).join('.')))) return null;
  if (!(Number(exp) > Date.now())) return null;
  return { serviceId, userId, nonce };
}

function createPkcePair(): { verifier: string; challenge: string } {
  const verifier = randomToken(32);
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

// ------------------------------------------------------------------ Pinned Auth HTTP Transport

async function readBoundedAuthResponse(res: Response, signal: AbortSignal): Promise<string> {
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
      if (total + value.byteLength > MAX_AUTH_RESPONSE_BYTES) {
        void reader.cancel().catch(() => undefined);
        throw new RestServiceAuthError('AUTH_RESPONSE_TOO_LARGE', 'Resposta do provedor de autenticação excedeu o limite de 512 KB.');
      }
      chunks.push(value);
      total += value.byteLength;
    }
    return Buffer.concat(chunks).toString('utf8');
  } catch (err) {
    void reader.cancel().catch(() => undefined);
    throw err;
  } finally {
    reader.releaseLock();
  }
}

/** Sanitiza erro do provedor de auth: extrai apenas código OAuth seguro (`error`) ou status HTTP, nunca segredos (nem os `secrets` enviados e ecoados). */
function safeProviderError(status: number, bodyText: string, secrets: string[] = []): { message: string; oauthError?: string } {
  try {
    const parsed = JSON.parse(bodyText) as Record<string, unknown>;
    if (typeof parsed.error === 'string' && /^[A-Za-z0-9_.\-]{1,64}$/.test(parsed.error)
      && !containsSensitive(parsed.error, sensitiveVariants(secrets))) {
      return {
        oauthError: parsed.error,
        message: `Provedor retornou HTTP ${status} (${parsed.error}).`,
      };
    }
  } catch {
    // corpo não JSON
  }
  return { message: `Provedor de autenticação retornou HTTP ${status}.` };
}

async function pinnedAuthRequest(
  rawUrl: string,
  opts: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
    assertDestination?: (url: URL) => void;
  },
): Promise<{ status: number; ok: boolean; text: string; parsedJson: unknown }> {
  const timer = AbortSignal.timeout(AUTH_FETCH_TIMEOUT_MS);
  const signal = opts.signal ? AbortSignal.any([timer, opts.signal]) : timer;

  let currentUrl = parsePublicUrl(rawUrl);
  opts.assertDestination?.(currentUrl);
  let currentMethod = opts.method;
  let currentBody = opts.body;
  let res: Response | null = null;

  for (let hop = 0; hop <= MAX_AUTH_REDIRECTS; hop++) {
    signal.throwIfAborted();
    res = await pinnedHttpRequest(currentUrl, {
      method: currentMethod,
      headers: opts.headers,
      body: currentMethod === 'GET' || currentMethod === 'HEAD' ? undefined : currentBody,
      signal,
      sensitive: true,
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      void res.body?.cancel().catch(() => undefined);
      if (!location) break;
      if (hop === MAX_AUTH_REDIRECTS) {
        throw new RestServiceAuthError('AUTH_REDIRECT_LIMIT', 'Limite de redirecionamentos atingido no servidor de autenticação.');
      }
      if (/[\\\u0000-\u0020\u007f]/.test(location) || location.includes('#')) {
        throw new RestServiceAuthError('AUTH_URL_INVALID', 'Redirecionamento inválido no servidor de autenticação.');
      }
      const nextUrl = parsePublicUrl(new URL(location, currentUrl).toString());
      assertRedirectOrigin(currentUrl, nextUrl);
      opts.assertDestination?.(nextUrl);
      if (res.status === 303) {
        currentMethod = 'GET';
        currentBody = undefined;
      }
      currentUrl = nextUrl;
      continue;
    }
    break;
  }

  if (!res) throw new RestServiceAuthError('AUTH_UPSTREAM_ERROR', 'Sem resposta do servidor de autenticação.');
  const text = await readBoundedAuthResponse(res, signal);
  let parsedJson: unknown = null;
  if (text.trim()) {
    try {
      parsedJson = JSON.parse(text);
    } catch {
      parsedJson = null;
    }
  }
  return { status: res.status, ok: res.ok, text, parsedJson };
}

// ------------------------------------------------------------------ Single-Flight Token Engine

const inFlightRefreshes = new Map<string, Promise<StoredServiceAuthToken>>();

async function fetchClientCredentialsToken(cfg: ClientCredentialsAuthConfig, signal?: AbortSignal): Promise<StoredServiceAuthToken> {
  const form = new URLSearchParams();
  form.set('grant_type', 'client_credentials');
  if (cfg.scope.trim()) form.set('scope', cfg.scope.trim());
  if (cfg.audience.trim()) form.set('audience', cfg.audience.trim());
  for (const [k, v] of Object.entries(cfg.extraParams ?? {})) {
    if (k.trim() && v !== undefined) form.set(k.trim(), String(v));
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/x-www-form-urlencoded',
  };

  if (cfg.clientAuthMethod === 'basic') {
    const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
    headers.Authorization = `Basic ${basic}`;
  } else {
    form.set('client_id', cfg.clientId);
    if (cfg.clientSecret) form.set('client_secret', cfg.clientSecret);
  }

  const resp = await pinnedAuthRequest(cfg.tokenUrl, {
    method: 'POST',
    headers,
    body: form.toString(),
    signal,
  });

  if (!resp.ok) {
    const safe = safeProviderError(resp.status, resp.text);
    throw new RestServiceAuthError('AUTH_TOKEN_FAILED', safe.message);
  }
  if (!resp.parsedJson || typeof resp.parsedJson !== 'object') {
    throw new RestServiceAuthError('AUTH_INVALID_RESPONSE', 'O servidor OAuth não retornou um JSON válido.');
  }

  const rawToken = extractJsonPath(resp.parsedJson, cfg.tokenPath || 'access_token');
  if (typeof rawToken !== 'string' || !rawToken.trim()) {
    throw new RestServiceAuthError(
      'AUTH_TOKEN_MISSING',
      `Campo "${cfg.tokenPath || 'access_token'}" não encontrado na resposta OAuth.`,
    );
  }
  const accessToken = rawToken.trim();
  const expiresAt = computeTokenExpiresAt(resp.parsedJson, accessToken, cfg.expiresInPath || 'expires_in', '', cfg.fallbackTtlSec);
  const rawType = extractJsonPath(resp.parsedJson, 'token_type');

  return {
    accessToken,
    tokenType: typeof rawType === 'string' ? rawType : undefined,
    obtainedAt: Date.now(),
    expiresAt,
  };
}

async function refreshAuthorizationCodeToken(
  cfg: AuthorizationCodeAuthConfig,
  currentToken: StoredServiceAuthToken | null,
  signal?: AbortSignal,
): Promise<StoredServiceAuthToken> {
  if (!currentToken?.refreshToken) {
    throw new RestServiceAuthError(
      'SERVICE_AUTH_REQUIRED',
      'Este serviço precisa ser conectado via OAuth 2.0 (nenhum refresh_token disponível).',
      true,
    );
  }

  const form = new URLSearchParams();
  form.set('grant_type', 'refresh_token');
  form.set('refresh_token', currentToken.refreshToken);
  if (cfg.scopes.trim()) form.set('scope', cfg.scopes.trim());

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  if (cfg.clientAuthMethod === 'basic' && cfg.clientSecret) {
    const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
    headers.Authorization = `Basic ${basic}`;
  } else {
    form.set('client_id', cfg.clientId);
    if (cfg.clientSecret) form.set('client_secret', cfg.clientSecret);
  }

  const resp = await pinnedAuthRequest(cfg.tokenUrl, {
    method: 'POST',
    headers,
    body: form.toString(),
    signal,
  });

  if (!resp.ok) {
    const safe = safeProviderError(resp.status, resp.text);
    const needsReconnect = safe.oauthError === 'invalid_grant' || resp.status === 400 || resp.status === 401;
    throw new RestServiceAuthError(
      needsReconnect ? 'SERVICE_AUTH_REQUIRED' : 'AUTH_REFRESH_FAILED',
      needsReconnect ? `${safe.message} Reconecte a conta OAuth do serviço.` : safe.message,
      needsReconnect,
    );
  }
  if (!resp.parsedJson || typeof resp.parsedJson !== 'object') {
    throw new RestServiceAuthError('AUTH_INVALID_RESPONSE', 'O servidor OAuth não retornou um JSON válido na renovação.');
  }

  const rawToken = extractJsonPath(resp.parsedJson, cfg.tokenPath || 'access_token');
  if (typeof rawToken !== 'string' || !rawToken.trim()) {
    throw new RestServiceAuthError(
      'AUTH_TOKEN_MISSING',
      `Campo "${cfg.tokenPath || 'access_token'}" não encontrado na resposta de renovação OAuth.`,
    );
  }
  const accessToken = rawToken.trim();
  const rotatedRefresh = extractJsonPath(resp.parsedJson, cfg.refreshTokenPath || 'refresh_token');
  const refreshToken = typeof rotatedRefresh === 'string' && rotatedRefresh.trim() ? rotatedRefresh.trim() : currentToken.refreshToken;
  const expiresAt = computeTokenExpiresAt(resp.parsedJson, accessToken, cfg.expiresInPath || 'expires_in', '', cfg.fallbackTtlSec);
  const rawType = extractJsonPath(resp.parsedJson, 'token_type');

  return {
    accessToken,
    refreshToken,
    tokenType: typeof rawType === 'string' ? rawType : currentToken.tokenType,
    obtainedAt: Date.now(),
    expiresAt,
  };
}

async function fetchCustomEndpointToken(
  svc: RestService,
  cfg: CustomTokenAuthConfig,
  signal?: AbortSignal,
): Promise<StoredServiceAuthToken> {
  let targetUrl: string;
  let method: string;
  const headers: Record<string, string> = { Accept: 'application/json' };
  let body: string | undefined;
  let instanceHeaders: RestHeaderSecret[] = [];

  if (cfg.source === 'endpoint') {
    if (!cfg.authEndpointId) {
      throw new RestServiceAuthError('AUTH_CONFIG_INVALID', 'Nenhum endpoint de autenticação selecionado no serviço.');
    }
    const authEp = await prisma.restEndpoint.findFirst({
      where: { id: cfg.authEndpointId, userId: svc.userId },
    });
    if (!authEp) {
      throw new RestServiceAuthError('AUTH_ENDPOINT_NOT_FOUND', 'O endpoint de autenticação configurado não foi encontrado.');
    }
    const storedHeaders = decryptEndpointHeaders(authEp.headers);
    const mappings = parseUrlParams(authEp.urlParams);
    const refSignal = signal ?? AbortSignal.timeout(AUTH_FETCH_TIMEOUT_MS);
    const prepared = await prepareRestReferences(authEp, storedHeaders, mappings, refSignal);
    const parsedUrl = parsePublicUrl(authEp.url);
    const resolved = await prepared.resolveHeaders(parsedUrl);
    if (svc.definitionId && svc.instanceHeaders && authEp.serviceId === svc.id && authEp.useServiceAuth !== false) {
      // Os campos do Omie são marcadores internos que viram corpo da requisição; nunca saem como cabeçalho.
      instanceHeaders = decryptEndpointHeaders(svc.instanceHeaders).filter((h) => !isOmieCredentialField(h.name));
    }
    for (const h of applyInstanceHeaders(resolved.headers, instanceHeaders)) {
      if (h.name.trim()) headers[h.name.trim()] = h.value;
    }
    targetUrl = authEp.url;
    method = authEp.method;
    if (method !== 'GET' && cfg.requestBody?.trim()) {
      body = cfg.requestBody;
      if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
        headers['Content-Type'] = 'application/json';
      }
    }
  } else {
    if (!cfg.tokenUrl?.trim()) {
      throw new RestServiceAuthError('AUTH_CONFIG_INVALID', 'Informe a URL do endpoint de geração de token.');
    }
    targetUrl = cfg.tokenUrl.trim();
    method = cfg.method || 'POST';
    for (const h of cfg.headers ?? []) {
      if (h.name.trim()) headers[h.name.trim()] = h.value;
    }
    if (method !== 'GET' && cfg.bodyFormat !== 'none' && cfg.body?.trim()) {
      body = cfg.body;
      if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
        headers['Content-Type'] = cfg.bodyFormat === 'form' ? 'application/x-www-form-urlencoded' : 'application/json';
      }
    }
  }

  const assertDestination = (url: URL) => {
    if (instanceHeaders.length && !isInstanceDestination(svc.baseUrl, url)) {
      throw new RestServiceAuthError(
        'AUTH_URL_INVALID',
        'O endpoint de autenticação precisa usar a URL base da instância para enviar os cabeçalhos dela.',
      );
    }
  };
  const resp = await pinnedAuthRequest(targetUrl, { method, headers, body, signal, assertDestination });
  if (!resp.ok) {
    const safe = safeProviderError(resp.status, resp.text, instanceHeaders.map((h) => h.value));
    throw new RestServiceAuthError('AUTH_TOKEN_FAILED', safe.message);
  }

  let accessToken: string | null = null;
  if (resp.parsedJson && typeof resp.parsedJson === 'object') {
    const extracted = extractJsonPath(resp.parsedJson, cfg.tokenPath);
    if (typeof extracted === 'string' && extracted.trim()) {
      accessToken = extracted.trim();
    }
  } else if (cfg.tokenPath.trim() === '$raw' && resp.text.trim()) {
    accessToken = resp.text.trim();
  }

  if (!accessToken) {
    throw new RestServiceAuthError(
      'AUTH_TOKEN_MISSING',
      `Não foi possível extrair o token no caminho "${cfg.tokenPath}" da resposta.`,
    );
  }

  const expiresAt = computeTokenExpiresAt(
    resp.parsedJson,
    accessToken,
    cfg.expiresInPath ?? '',
    cfg.expiresAtPath ?? '',
    cfg.fallbackTtlSec,
  );

  return {
    accessToken,
    obtainedAt: Date.now(),
    expiresAt,
  };
}

/**
 * Executa a obtenção/renovação do token de um serviço com lock anti-concorrência (single-flight)
 * e persiste o resultado cifrado (ou erro sanitizado) em `RestService`.
 */
export async function refreshServiceAuthToken(
  serviceId: string,
  userId: string,
  opts: { signal?: AbortSignal; previousToken?: string } = {},
): Promise<{ token: StoredServiceAuthToken; durationMs: number }> {
  const started = performance.now();

  const existing = inFlightRefreshes.get(serviceId);
  if (existing) {
    const token = await existing;
    return { token, durationMs: Math.round(performance.now() - started) };
  }

  const run = (async (): Promise<StoredServiceAuthToken> => {
    const svc = await prisma.restService.findFirst({ where: { id: serviceId, userId } });
    if (!svc) throw new RestServiceAuthError('SERVICE_NOT_FOUND', 'Serviço não encontrado.');
    const cfg = decryptServiceAuthConfig(svc.authConfig);
    if (svc.authType === 'none' || cfg.type === 'none') {
      throw new RestServiceAuthError('AUTH_NOT_CONFIGURED', 'Este serviço não possui autenticação gerenciada configurada.');
    }
    if (cfg.type === 'bearer_token') {
      throw new RestServiceAuthError('AUTH_NOT_REFRESHABLE', 'Token Bearer fixo não possui renovação automática.');
    }

    const currentToken = decryptServiceAuthToken(svc.authToken);
    // Se outra requisição concorrente já renovou o token enquanto aguardávamos (401 race), reutilizar imediatamente!
    if (
      opts.previousToken &&
      currentToken?.accessToken &&
      currentToken.accessToken !== opts.previousToken &&
      (!currentToken.expiresAt || currentToken.expiresAt > Date.now() + cfg.refreshMarginSec * 1000)
    ) {
      return currentToken;
    }

    try {
      let nextToken: StoredServiceAuthToken;
      if (cfg.type === 'oauth2_client_credentials') {
        nextToken = await fetchClientCredentialsToken(cfg, opts.signal);
      } else if (cfg.type === 'oauth2_authorization_code') {
        nextToken = await refreshAuthorizationCodeToken(cfg, currentToken, opts.signal);
      } else {
        nextToken = await fetchCustomEndpointToken(svc, cfg, opts.signal);
      }

      await prisma.restService.update({
        where: { id: svc.id },
        data: {
          authToken: encryptServiceAuthToken(nextToken),
          authTokenExpiresAt: nextToken.expiresAt ? new Date(nextToken.expiresAt) : null,
          authStatus: 'active',
          authLastError: null,
          authUpdatedAt: new Date(),
        },
      });
      return nextToken;
    } catch (err) {
      const safeErr =
        err instanceof RestServiceAuthError
          ? err
          : err instanceof NetworkPolicyError
            ? new RestServiceAuthError(err.code, err.message)
            : new RestServiceAuthError('AUTH_REFRESH_FAILED', 'Falha ao obter ou renovar o token do serviço.');

      await prisma.restService
        .update({
          where: { id: svc.id },
          data: {
            authStatus: safeErr.needsReconnect ? 'needs_auth' : 'error',
            authLastError: safeErr.message.slice(0, 300),
          },
        })
        .catch(() => undefined);

      throw safeErr;
    }
  })();

  inFlightRefreshes.set(serviceId, run);
  try {
    const token = await run;
    return { token, durationMs: Math.round(performance.now() - started) };
  } finally {
    if (inFlightRefreshes.get(serviceId) === run) {
      inFlightRefreshes.delete(serviceId);
    }
  }
}

/**
 * Resolve o cabeçalho de autenticação gerenciada de um `RestService` para um endpoint:
 * - Respeita guarda de recursão (nunca injeta no próprio `authEndpointId`).
 * - Para `bearer_token`, retorna diretamente o token fixo cifrado na configuração (sem renovação).
 * - Usa token em cache se ainda válido acima da margem proativa (`refreshMarginSec`).
 * - Caso expirado/ausente ou `forceRefresh`, renova com single-flight lock.
 */
export async function resolveServiceAuthHeader(
  serviceId: string,
  userId: string,
  opts: { endpointId?: string; forceRefresh?: boolean; previousToken?: string; signal?: AbortSignal } = {},
): Promise<ResolvedServiceAuth | null> {
  const svc = await prisma.restService.findFirst({ where: { id: serviceId, userId } });
  if (!svc || svc.authType === 'none') return null;

  const cfg = decryptServiceAuthConfig(svc.authConfig);
  if (cfg.type === 'none') return null;

  const headerName = cfg.headerName?.trim() || 'Authorization';
  const tokenPrefix = cfg.tokenPrefix ?? 'Bearer ';

  if (cfg.type === 'bearer_token') {
    if (!cfg.token) return null;
    return {
      headerName,
      headerValue: `${tokenPrefix}${cfg.token}`,
      secretValue: cfg.token,
      fromCache: true,
      retryOn401: false,
      retryOn403: false,
      expiresAt: null,
    };
  }

  // Guarda contra recursão infinita: o próprio endpoint de login/token nunca herda o token do serviço
  if (cfg.type === 'custom_token' && cfg.source === 'endpoint' && opts.endpointId && cfg.authEndpointId === opts.endpointId) {
    return null;
  }

  const marginMs = Math.max(0, cfg.refreshMarginSec ?? 60) * 1000;

  if (!opts.forceRefresh) {
    const cached = decryptServiceAuthToken(svc.authToken);
    if (cached?.accessToken) {
      const stillValid = !cached.expiresAt || cached.expiresAt > Date.now() + marginMs;
      if (stillValid) {
        return {
          headerName,
          headerValue: `${tokenPrefix}${cached.accessToken}`,
          secretValue: cached.accessToken,
          fromCache: true,
          retryOn401: cfg.retryOn401 ?? true,
          retryOn403: cfg.retryOn403 ?? false,
          expiresAt: cached.expiresAt,
        };
      }
    }
  }

  const { token } = await refreshServiceAuthToken(serviceId, userId, {
    signal: opts.signal,
    previousToken: opts.previousToken,
  });

  return {
    headerName,
    headerValue: `${tokenPrefix}${token.accessToken}`,
    secretValue: token.accessToken,
    fromCache: false,
    retryOn401: cfg.retryOn401 ?? true,
    retryOn403: cfg.retryOn403 ?? false,
    expiresAt: token.expiresAt,
  };
}

// ------------------------------------------------------------------ OAuth 2.0 Authorization Code Start & Callback

export async function startServiceOAuthAuthorization(serviceId: string, userId: string): Promise<{ authorizeUrl: string }> {
  const svc = await prisma.restService.findFirst({ where: { id: serviceId, userId } });
  if (!svc) throw new RestServiceAuthError('SERVICE_NOT_FOUND', 'Serviço não encontrado.');
  const cfg = decryptServiceAuthConfig(svc.authConfig);
  if (svc.authType !== 'oauth2_authorization_code' || cfg.type !== 'oauth2_authorization_code') {
    throw new RestServiceAuthError('AUTH_NOT_OAUTH_CODE', 'Configure o serviço como OAuth 2.0 Authorization Code antes de conectar.');
  }

  const authUrl = parsePublicUrl(cfg.authorizationUrl);
  const nonce = randomToken(16);
  const pkce = cfg.usePkce ? createPkcePair() : null;
  const state = signServiceOAuthState(svc.id, userId, nonce);

  await prisma.restService.update({
    where: { id: svc.id },
    data: {
      authCodeVerifier: encryptJson({ verifier: pkce?.verifier ?? null, nonce }),
    },
  });

  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', cfg.clientId);
  authUrl.searchParams.set('redirect_uri', env.appUrl + REST_SERVICE_OAUTH_CALLBACK_PATH);
  authUrl.searchParams.set('state', state);
  if (cfg.scopes.trim()) authUrl.searchParams.set('scope', cfg.scopes.trim());
  if (pkce) {
    authUrl.searchParams.set('code_challenge', pkce.challenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
  }
  for (const [k, v] of Object.entries(cfg.extraAuthParams ?? {})) {
    if (k.trim() && v !== undefined && !['client_id', 'redirect_uri', 'state', 'response_type', 'code_challenge', 'code_challenge_method'].includes(k.trim())) {
      authUrl.searchParams.set(k.trim(), String(v));
    }
  }

  return { authorizeUrl: authUrl.toString() };
}

export async function completeServiceOAuthCallback(state: string, code: string): Promise<{ serviceId: string }> {
  const verified = verifyServiceOAuthState(state);
  if (!verified) {
    throw new RestServiceAuthError('OAUTH_STATE_INVALID', 'Estado OAuth inválido ou expirado.');
  }

  const svc = await prisma.restService.findFirst({ where: { id: verified.serviceId, userId: verified.userId } });
  if (!svc) throw new RestServiceAuthError('SERVICE_NOT_FOUND', 'Serviço não encontrado.');

  const storedState = decryptJson<{ verifier?: string | null; nonce?: string } | null>(svc.authCodeVerifier, null);
  if (!storedState?.nonce || !safeEqual(storedState.nonce, verified.nonce)) {
    throw new RestServiceAuthError('OAUTH_NONCE_MISMATCH', 'Fluxo OAuth expirado ou já consumido; conecte novamente.');
  }

  const cfg = decryptServiceAuthConfig(svc.authConfig);
  if (svc.authType !== 'oauth2_authorization_code' || cfg.type !== 'oauth2_authorization_code') {
    throw new RestServiceAuthError('AUTH_NOT_OAUTH_CODE', 'Configuração OAuth do serviço foi alterada.');
  }

  const form = new URLSearchParams();
  form.set('grant_type', 'authorization_code');
  form.set('code', code);
  form.set('redirect_uri', env.appUrl + REST_SERVICE_OAUTH_CALLBACK_PATH);
  if (storedState.verifier) form.set('code_verifier', storedState.verifier);

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/x-www-form-urlencoded',
  };
  if (cfg.clientAuthMethod === 'basic' && cfg.clientSecret) {
    const basic = Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64');
    headers.Authorization = `Basic ${basic}`;
  } else {
    form.set('client_id', cfg.clientId);
    if (cfg.clientSecret) form.set('client_secret', cfg.clientSecret);
  }

  try {
    const resp = await pinnedAuthRequest(cfg.tokenUrl, {
      method: 'POST',
      headers,
      body: form.toString(),
    });
    if (!resp.ok) {
      const safe = safeProviderError(resp.status, resp.text);
      throw new RestServiceAuthError('OAUTH_EXCHANGE_FAILED', safe.message, true);
    }
    if (!resp.parsedJson || typeof resp.parsedJson !== 'object') {
      throw new RestServiceAuthError('AUTH_INVALID_RESPONSE', 'O servidor OAuth não retornou um JSON válido.');
    }

    const rawToken = extractJsonPath(resp.parsedJson, cfg.tokenPath || 'access_token');
    if (typeof rawToken !== 'string' || !rawToken.trim()) {
      throw new RestServiceAuthError('AUTH_TOKEN_MISSING', `Campo "${cfg.tokenPath || 'access_token'}" ausente na resposta OAuth.`);
    }
    const accessToken = rawToken.trim();
    const rawRefresh = extractJsonPath(resp.parsedJson, cfg.refreshTokenPath || 'refresh_token');
    const refreshToken = typeof rawRefresh === 'string' && rawRefresh.trim() ? rawRefresh.trim() : undefined;
    const expiresAt = computeTokenExpiresAt(resp.parsedJson, accessToken, cfg.expiresInPath || 'expires_in', '', cfg.fallbackTtlSec);
    const rawType = extractJsonPath(resp.parsedJson, 'token_type');

    const stored: StoredServiceAuthToken = {
      accessToken,
      refreshToken,
      tokenType: typeof rawType === 'string' ? rawType : undefined,
      obtainedAt: Date.now(),
      expiresAt,
    };

    await prisma.restService.update({
      where: { id: svc.id },
      data: {
        authToken: encryptServiceAuthToken(stored),
        authTokenExpiresAt: expiresAt ? new Date(expiresAt) : null,
        authStatus: 'active',
        authLastError: null,
        authUpdatedAt: new Date(),
        authCodeVerifier: null,
      },
    });

    return { serviceId: svc.id };
  } catch (err) {
    const safeMsg = err instanceof RestServiceAuthError ? err.message : 'Falha ao trocar código OAuth por token.';
    await prisma.restService
      .update({
        where: { id: svc.id },
        data: {
          authStatus: 'error',
          authLastError: safeMsg.slice(0, 300),
          authCodeVerifier: null,
        },
      })
      .catch(() => undefined);
    throw err instanceof RestServiceAuthError ? err : new RestServiceAuthError('OAUTH_EXCHANGE_FAILED', safeMsg);
  }
}

export function isServiceAuthSensitiveHeader(name: string): boolean {
  return isSensitiveHeader(name);
}
