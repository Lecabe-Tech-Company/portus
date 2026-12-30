import type { HttpMethod, RestServiceAuthType, RestServiceSummary } from '@/lib/types';

export interface LoginHeader {
  name: string;
  value: string;
  secret: boolean;
  valueSet?: boolean;
}

/** Autenticação como a tela edita. Segredos começam vazios: `saved` diz quais já existem no servidor. */
export interface AuthDraft {
  type: RestServiceAuthType;
  headerName: string;
  tokenPrefix: string;
  refreshMarginSec: string;
  retryOn401: boolean;
  retryOn403: boolean;
  token: string;
  authorizationUrl: string;
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  scope: string;
  audience: string;
  clientAuthMethod: 'body' | 'basic';
  usePkce: boolean;
  extraParams: string;
  tokenPath: string;
  refreshTokenPath: string;
  expiresInPath: string;
  expiresAtPath: string;
  fallbackTtlSec: string;
  source: 'endpoint' | 'direct';
  authEndpointId: string;
  requestBody: string;
  method: HttpMethod;
  headers: LoginHeader[];
  bodyFormat: 'json' | 'form' | 'none';
  body: string;
  saved: { token: boolean; clientSecret: boolean; requestBody: boolean; body: boolean };
}

export interface FieldsProps {
  draft: AuthDraft;
  patch: (change: Partial<AuthDraft>) => void;
  errors: Record<string, string>;
}

/** "chave=valor" por linha, como as pessoas copiam da documentação. */
function parseLines(text: string) {
  return Object.fromEntries(text.split('\n').map((line) => line.trim()).filter((line) => line.indexOf('=') > 0).map((line) => {
    const at = line.indexOf('=');
    return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
  }));
}

const formatLines = (value: unknown) => Object.entries((value ?? {}) as Record<string, unknown>).filter(([, item]) => typeof item === 'string').map(([key, item]) => `${key}=${item}`).join('\n');

export function draftFromService({ auth }: RestServiceSummary): AuthDraft {
  const config = (auth?.config ?? {}) as Record<string, unknown>;
  const text = (key: string, fallback = '') => (typeof config[key] === 'string' ? config[key] as string : fallback);
  const flag = (key: string, fallback: boolean) => (typeof config[key] === 'boolean' ? config[key] as boolean : fallback);
  const amount = (key: string, fallback: number) => String(typeof config[key] === 'number' ? config[key] : fallback);
  const type = auth?.type ?? 'none';
  const headers = Array.isArray(config.headers) ? config.headers as (Omit<LoginHeader, 'value'> & { value: string | null })[] : [];
  return {
    type,
    headerName: text('headerName', auth?.headerName || 'Authorization'),
    tokenPrefix: text('tokenPrefix', auth?.tokenPrefix ?? 'Bearer '),
    refreshMarginSec: amount('refreshMarginSec', 60),
    retryOn401: flag('retryOn401', true),
    retryOn403: flag('retryOn403', false),
    token: '',
    authorizationUrl: text('authorizationUrl'),
    tokenUrl: text('tokenUrl'),
    clientId: text('clientId'),
    clientSecret: '',
    scope: text('scope', text('scopes')),
    audience: text('audience'),
    clientAuthMethod: config.clientAuthMethod === 'basic' ? 'basic' : 'body',
    usePkce: flag('usePkce', true),
    extraParams: formatLines(config.extraParams ?? config.extraAuthParams),
    tokenPath: text('tokenPath') || 'access_token',
    refreshTokenPath: text('refreshTokenPath') || 'refresh_token',
    expiresInPath: text('expiresInPath', 'expires_in'),
    expiresAtPath: text('expiresAtPath'),
    fallbackTtlSec: amount('fallbackTtlSec', 3600),
    source: config.source === 'direct' ? 'direct' : 'endpoint',
    authEndpointId: text('authEndpointId'),
    requestBody: '',
    method: text('method', 'POST') as HttpMethod,
    headers: headers.map(({ name, value, secret, valueSet }) => ({ name, value: value ?? '', secret, valueSet })),
    bodyFormat: config.bodyFormat === 'form' || config.bodyFormat === 'none' ? config.bodyFormat : 'json',
    body: '',
    saved: {
      token: type === 'bearer_token' && Boolean(config.hasToken ?? auth?.hasToken),
      clientSecret: Boolean(config.hasClientSecret),
      requestBody: Boolean(config.hasRequestBody),
      body: Boolean(config.hasBody),
    },
  };
}

/** Corpo de PATCH /rest-services/:id/auth. Segredo vazio não vai, para o servidor manter o que já tem. */
export function payloadFrom(draft: AuthDraft) {
  const injection = { headerName: draft.headerName.trim() || 'Authorization', tokenPrefix: draft.tokenPrefix };
  const ttl = Math.max(0, Number(draft.fallbackTtlSec) || 0);
  const renewal = { ...injection, refreshMarginSec: Math.max(0, Math.min(3600, Number(draft.refreshMarginSec) || 60)), retryOn401: draft.retryOn401, retryOn403: draft.retryOn403, fallbackTtlSec: ttl };
  const client = { tokenUrl: draft.tokenUrl.trim(), clientId: draft.clientId.trim(), ...(draft.clientSecret ? { clientSecret: draft.clientSecret } : {}), clientAuthMethod: draft.clientAuthMethod };
  const paths = { tokenPath: draft.tokenPath.trim() || 'access_token', expiresInPath: draft.expiresInPath.trim() || 'expires_in' };

  switch (draft.type) {
    case 'none': return { type: draft.type };
    case 'bearer_token': return { type: draft.type, ...(draft.token.trim() ? { token: draft.token.trim() } : {}), ...injection };
    case 'oauth2_client_credentials':
      return { type: draft.type, ...client, ...paths, ...renewal, scope: draft.scope.trim(), audience: draft.audience.trim(), extraParams: parseLines(draft.extraParams) };
    case 'oauth2_authorization_code':
      return { type: draft.type, ...client, ...paths, ...renewal, authorizationUrl: draft.authorizationUrl.trim(), scopes: draft.scope.trim(), usePkce: draft.usePkce, extraAuthParams: parseLines(draft.extraParams), refreshTokenPath: draft.refreshTokenPath.trim() || 'refresh_token' };
    case 'custom_token': return {
      type: draft.type,
      source: draft.source,
      ...(draft.source === 'endpoint'
        ? { authEndpointId: draft.authEndpointId || null, requestBody: draft.requestBody || undefined, keepRequestBody: !draft.requestBody && draft.saved.requestBody }
        : {
            tokenUrl: draft.tokenUrl.trim(), method: draft.method, bodyFormat: draft.bodyFormat, body: draft.body || undefined, keepBody: !draft.body && draft.saved.body,
            headers: draft.headers.filter((header) => header.name.trim()).map(({ name, value, secret }) => ({ name: name.trim(), value, secret })),
          }),
      tokenPath: draft.tokenPath.trim(),
      expiresInPath: draft.expiresInPath.trim(),
      expiresAtPath: draft.expiresAtPath.trim(),
      ...renewal,
    };
  }
}
