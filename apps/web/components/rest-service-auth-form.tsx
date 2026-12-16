'use client';

import { SearchSelect } from '@/components/ui/search-select';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unplug,
} from 'lucide-react';
import { toast } from 'react-toastify';
import { CopyButton } from '@/components/copy-button';
import { ErrorState } from '@/components/empty-state';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { cn } from '@/lib/utils';
import type { HttpMethod, RestEndpointSummary, RestServiceAuthType, RestServiceSummary } from '@/lib/types';

const SELECT_CLS =
  'h-9 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--title)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]';

const AUTH_MODES: { value: RestServiceAuthType; label: string; hint: string }[] = [
  { value: 'none', label: 'Nenhuma', hint: 'Cada endpoint usa apenas os próprios headers.' },
  { value: 'bearer_token', label: 'Bearer Token (Header)', hint: 'Token fixo injetado no cabeçalho de todos os endpoints da API.' },
  { value: 'oauth2_client_credentials', label: 'OAuth 2.0 Client Credentials', hint: 'Machine-to-machine (client_id + client_secret).' },
  { value: 'custom_token', label: 'Endpoint de Token', hint: 'Chama um endpoint/URL de login e extrai o token do JSON.' },
  { value: 'oauth2_authorization_code', label: 'OAuth 2.0 Authorization Code', hint: 'Conecta via navegador com renovação via refresh_token.' },
];

const METHODS: HttpMethod[] = ['POST', 'GET', 'PUT', 'PATCH', 'DELETE'];

interface CustomHeaderRow {
  name: string;
  value: string;
  secret: boolean;
  valueSet?: boolean;
}

function parseKeyValueLines(raw: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      if (k) out[k] = v;
    }
  }
  return out;
}

function formatKeyValueLines(rec: unknown): string {
  if (!rec || typeof rec !== 'object') return '';
  return Object.entries(rec as Record<string, unknown>)
    .filter(([k, v]) => k && typeof v === 'string')
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
}

function formatExpiryLabel(iso: string | null): string {
  if (!iso) return 'Sem data de expiração';
  const ms = Date.parse(iso) - Date.now();
  const formatted = new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  if (ms <= 0) return `Expirado em ${formatted}`;
  const mins = Math.round(ms / 60_000);
  if (mins < 60) return `Expira em ~${mins} min (${formatted})`;
  const hrs = Math.round(mins / 60);
  return `Expira em ~${hrs}h (${formatted})`;
}

function SectionCard({
  title,
  description,
  icon,
  action,
  children,
}: {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-4">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[14.5px] font-semibold text-[var(--title)]">
            {icon}
            {title}
          </h2>
          {description && <p className="mt-0.5 text-[12.5px] text-[var(--muted)]">{description}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      <div className="grid gap-4 p-5">{children}</div>
    </section>
  );
}

export interface RestServiceAuthFormProps {
  service: RestServiceSummary;
  endpoints: RestEndpointSummary[];
  onSaved: (svc: RestServiceSummary) => void;
  /** Rota para botão Voltar no modo página dedicada. */
  backHref?: string;
  /** Callback de fechamento quando usado dentro de um diálogo. */
  onCancel?: () => void;
  /** Layout de página (cards completos) vs compacto (diálogo). */
  layout?: 'page' | 'dialog';
}

export function RestServiceAuthForm({
  service,
  endpoints,
  onSaved,
  backHref,
  onCancel,
  layout = 'page',
}: RestServiceAuthFormProps) {
  const [authType, setAuthType] = useState<RestServiceAuthType>('none');

  // Shared injection & refresh settings
  const [headerName, setHeaderName] = useState('Authorization');
  const [tokenPrefix, setTokenPrefix] = useState('Bearer ');
  const [refreshMarginSec, setRefreshMarginSec] = useState('60');
  const [retryOn401, setRetryOn401] = useState(true);
  const [retryOn403, setRetryOn403] = useState(false);

  // Static Bearer Token
  const [bearerToken, setBearerToken] = useState('');
  const [hasBearerToken, setHasBearerToken] = useState(false);

  // OAuth2 shared
  const [authorizationUrl, setAuthorizationUrl] = useState('');
  const [tokenUrl, setTokenUrl] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [hasClientSecret, setHasClientSecret] = useState(false);
  const [scope, setScope] = useState('');
  const [audience, setAudience] = useState('');
  const [clientAuthMethod, setClientAuthMethod] = useState<'body' | 'basic'>('body');
  const [usePkce, setUsePkce] = useState(true);
  const [extraParamsText, setExtraParamsText] = useState('');
  const [tokenPath, setTokenPath] = useState('access_token');
  const [refreshTokenPath, setRefreshTokenPath] = useState('refresh_token');
  const [expiresInPath, setExpiresInPath] = useState('expires_in');
  const [expiresAtPath, setExpiresAtPath] = useState('');
  const [fallbackTtlSec, setFallbackTtlSec] = useState('3600');

  // Custom Token Endpoint
  const [customSource, setCustomSource] = useState<'endpoint' | 'direct'>('endpoint');
  const [authEndpointId, setAuthEndpointId] = useState('');
  const [requestBody, setRequestBody] = useState('');
  const [hasRequestBody, setHasRequestBody] = useState(false);
  const [customMethod, setCustomMethod] = useState<HttpMethod>('POST');
  const [customHeaders, setCustomHeaders] = useState<CustomHeaderRow[]>([]);
  const [bodyFormat, setBodyFormat] = useState<'json' | 'form' | 'none'>('json');
  const [directBody, setDirectBody] = useState('');
  const [hasDirectBody, setHasDirectBody] = useState(false);

  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  // Ordenar endpoints colocando os desta API primeiro
  const sortedEndpoints = useMemo(() => {
    return [...endpoints].sort((a, b) => {
      const aOwn = a.serviceId === service.id ? 0 : 1;
      const bOwn = b.serviceId === service.id ? 0 : 1;
      if (aOwn !== bOwn) return aOwn - bOwn;
      return a.name.localeCompare(b.name);
    });
  }, [endpoints, service.id]);

  useEffect(() => {
    const auth = service.auth;
    const cfg = (auth?.config ?? {}) as Record<string, unknown>;
    const type = auth?.type ?? 'none';

    setAuthType(type);
    setHeaderName(typeof cfg.headerName === 'string' ? cfg.headerName : auth?.headerName || 'Authorization');
    setTokenPrefix(typeof cfg.tokenPrefix === 'string' ? cfg.tokenPrefix : auth?.tokenPrefix ?? 'Bearer ');
    setRefreshMarginSec(String(typeof cfg.refreshMarginSec === 'number' ? cfg.refreshMarginSec : 60));
    setRetryOn401(typeof cfg.retryOn401 === 'boolean' ? cfg.retryOn401 : true);
    setRetryOn403(typeof cfg.retryOn403 === 'boolean' ? cfg.retryOn403 : false);

    setBearerToken('');
    setHasBearerToken(type === 'bearer_token' && Boolean(cfg.hasToken ?? auth?.hasToken));

    setAuthorizationUrl(typeof cfg.authorizationUrl === 'string' ? cfg.authorizationUrl : '');
    setTokenUrl(typeof cfg.tokenUrl === 'string' ? cfg.tokenUrl : '');
    setClientId(typeof cfg.clientId === 'string' ? cfg.clientId : '');
    setClientSecret('');
    setHasClientSecret(Boolean(cfg.hasClientSecret));
    setScope(typeof cfg.scope === 'string' ? cfg.scope : typeof cfg.scopes === 'string' ? cfg.scopes : '');
    setAudience(typeof cfg.audience === 'string' ? cfg.audience : '');
    setClientAuthMethod(cfg.clientAuthMethod === 'basic' ? 'basic' : 'body');
    setUsePkce(typeof cfg.usePkce === 'boolean' ? cfg.usePkce : true);
    setExtraParamsText(formatKeyValueLines(cfg.extraParams ?? cfg.extraAuthParams));
    setTokenPath(typeof cfg.tokenPath === 'string' && cfg.tokenPath ? cfg.tokenPath : 'access_token');
    setRefreshTokenPath(typeof cfg.refreshTokenPath === 'string' && cfg.refreshTokenPath ? cfg.refreshTokenPath : 'refresh_token');
    setExpiresInPath(typeof cfg.expiresInPath === 'string' ? cfg.expiresInPath : 'expires_in');
    setExpiresAtPath(typeof cfg.expiresAtPath === 'string' ? cfg.expiresAtPath : '');
    setFallbackTtlSec(String(typeof cfg.fallbackTtlSec === 'number' ? cfg.fallbackTtlSec : 3600));

    setCustomSource(cfg.source === 'direct' ? 'direct' : 'endpoint');
    setAuthEndpointId(typeof cfg.authEndpointId === 'string' ? cfg.authEndpointId : '');
    setRequestBody('');
    setHasRequestBody(Boolean(cfg.hasRequestBody));
    setCustomMethod((typeof cfg.method === 'string' ? cfg.method : 'POST') as HttpMethod);
    setCustomHeaders(
      Array.isArray(cfg.headers)
        ? (cfg.headers as { name: string; value: string | null; secret: boolean; valueSet?: boolean }[]).map((h) => ({
            name: h.name,
            value: h.value ?? '',
            secret: h.secret,
            valueSet: h.valueSet,
          }))
        : [],
    );
    setBodyFormat(cfg.bodyFormat === 'form' || cfg.bodyFormat === 'none' ? cfg.bodyFormat : 'json');
    setDirectBody('');
    setHasDirectBody(Boolean(cfg.hasBody));

    setErrors({});
    setError(null);
  }, [service]);

  const auth = service.auth;
  const isSavedSameType = auth?.type === authType && authType !== 'none';

  function buildAuthPayload() {
    const common = {
      headerName: headerName.trim() || 'Authorization',
      tokenPrefix,
      refreshMarginSec: Math.max(0, Math.min(3600, Number(refreshMarginSec) || 60)),
      retryOn401,
      retryOn403,
    };

    if (authType === 'none') return { type: 'none' as const };

    if (authType === 'bearer_token') {
      return {
        type: 'bearer_token' as const,
        ...(bearerToken.trim() ? { token: bearerToken.trim() } : {}),
        headerName: headerName.trim() || 'Authorization',
        tokenPrefix,
      };
    }

    if (authType === 'oauth2_client_credentials') {
      return {
        type: 'oauth2_client_credentials' as const,
        tokenUrl: tokenUrl.trim(),
        clientId: clientId.trim(),
        ...(clientSecret ? { clientSecret } : {}),
        scope: scope.trim(),
        audience: audience.trim(),
        clientAuthMethod,
        extraParams: parseKeyValueLines(extraParamsText),
        tokenPath: tokenPath.trim() || 'access_token',
        expiresInPath: expiresInPath.trim() || 'expires_in',
        fallbackTtlSec: Math.max(0, Number(fallbackTtlSec) || 0),
        ...common,
      };
    }

    if (authType === 'oauth2_authorization_code') {
      return {
        type: 'oauth2_authorization_code' as const,
        authorizationUrl: authorizationUrl.trim(),
        tokenUrl: tokenUrl.trim(),
        clientId: clientId.trim(),
        ...(clientSecret ? { clientSecret } : {}),
        scopes: scope.trim(),
        usePkce,
        clientAuthMethod,
        extraAuthParams: parseKeyValueLines(extraParamsText),
        tokenPath: tokenPath.trim() || 'access_token',
        refreshTokenPath: refreshTokenPath.trim() || 'refresh_token',
        expiresInPath: expiresInPath.trim() || 'expires_in',
        fallbackTtlSec: Math.max(0, Number(fallbackTtlSec) || 0),
        ...common,
      };
    }

    return {
      type: 'custom_token' as const,
      source: customSource,
      ...(customSource === 'endpoint'
        ? {
            authEndpointId: authEndpointId || null,
            requestBody: requestBody || undefined,
            keepRequestBody: !requestBody && hasRequestBody,
          }
        : {
            tokenUrl: tokenUrl.trim(),
            method: customMethod,
            headers: customHeaders.filter((h) => h.name.trim()).map((h) => ({ name: h.name.trim(), value: h.value, secret: h.secret })),
            bodyFormat,
            body: directBody || undefined,
            keepBody: !directBody && hasDirectBody,
          }),
      tokenPath: tokenPath.trim(),
      expiresInPath: expiresInPath.trim(),
      expiresAtPath: expiresAtPath.trim(),
      fallbackTtlSec: Math.max(0, Number(fallbackTtlSec) || 0),
      ...common,
    };
  }

  async function saveAuth(e?: React.FormEvent): Promise<RestServiceSummary | null> {
    e?.preventDefault();
    setErrors({});
    setError(null);
    setSaving(true);
    try {
      const saved = await api.patch<RestServiceSummary>(`/rest-services/${service.id}/auth`, buildAuthPayload());
      onSaved(saved);
      toast.success(authType === 'none' ? 'Autenticação da API removida.' : 'Autenticação da API salva.');
      return saved;
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err));
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveAndRefresh() {
    const saved = await saveAuth();
    if (!saved || saved.auth?.type === 'none') return;
    setRefreshing(true);
    setError(null);
    try {
      const res = await api.post<{ service: RestServiceSummary; durationMs: number }>(`/rest-services/${service.id}/auth/refresh`);
      onSaved(res.service);
      toast.success(`Token obtido com sucesso em ${res.durationMs}ms!`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setRefreshing(false);
    }
  }

  async function handleSaveAndConnectOAuth() {
    const saved = await saveAuth();
    if (!saved) return;
    setConnecting(true);
    setError(null);
    try {
      const res = await api.post<{ authorizeUrl: string }>(`/rest-services/${service.id}/auth/oauth/start`);
      window.location.href = res.authorizeUrl;
    } catch (err) {
      setError(errorMessage(err));
      setConnecting(false);
    }
  }

  async function handleDisconnect() {
    setDisconnecting(true);
    setError(null);
    try {
      const updated = await api.post<RestServiceSummary>(`/rest-services/${service.id}/auth/disconnect`);
      onSaved(updated);
      toast.success('Token em cache removido.');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDisconnecting(false);
    }
  }

  const providerTitle =
    authType === 'bearer_token'
      ? 'Configuração do Bearer Token'
      : authType === 'oauth2_client_credentials'
        ? 'Configuração OAuth 2.0 Client Credentials'
        : authType === 'oauth2_authorization_code'
          ? 'Configuração OAuth 2.0 Authorization Code'
          : 'Configuração do Endpoint de Token';

  const providerDescription =
    authType === 'bearer_token'
      ? 'Defina o token fixo uma única vez. Todos os endpoints desta API herdarão automaticamente este cabeçalho (armazenado cifrado).'
      : authType === 'oauth2_client_credentials'
        ? 'Informe a URL de token e as credenciais da aplicação. Segredos são armazenados cifrados.'
        : authType === 'oauth2_authorization_code'
          ? 'Cadastre a Redirect URI abaixo no provedor OAuth e conecte sua conta pelo navegador.'
          : 'Escolha um endpoint já cadastrado ou configure diretamente a URL que retorna o token.';

  return (
    <form onSubmit={saveAuth} className={cn('grid gap-5', layout === 'page' && 'max-w-4xl')} noValidate>
      {/* Banner / Card de status do token em cache */}
      {auth && auth.type !== 'none' && (
        <div
          className={cn(
            'flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border px-5 py-4',
            auth.status === 'active'
              ? 'border-[var(--success)]/40 bg-[var(--success)]/5'
              : auth.status === 'error'
                ? 'border-[var(--danger-border)] bg-[var(--danger-soft)]/50'
                : 'border-[var(--border)] bg-[var(--surface)]',
          )}
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              {auth.status === 'active' ? (
                <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />
              ) : auth.status === 'error' ? (
                <AlertTriangle className="h-4 w-4 text-[var(--danger)]" />
              ) : (
                <Clock className="h-4 w-4 text-[var(--muted)]" />
              )}
              <span className="text-[13.5px] font-semibold text-[var(--title)]">
                {auth.type === 'bearer_token'
                  ? 'Bearer Token ativo'
                  : auth.status === 'active'
                    ? 'Token ativo em cache'
                    : auth.status === 'expired'
                      ? 'Token expirado (será renovado na próxima chamada)'
                      : auth.status === 'needs_auth'
                        ? 'Aguardando conexão OAuth'
                        : auth.status === 'error'
                          ? 'Erro na última renovação'
                          : 'Configurado (token ainda não gerado)'}
              </span>
              {auth.hasRefreshToken && <Badge variant="outline">refresh_token salvo</Badge>}
            </div>
            <p className="mt-1 text-[12.5px] text-[var(--muted)]">
              {auth.type === 'bearer_token'
                ? `Enviado automaticamente no cabeçalho ${auth.headerName} (${auth.tokenPrefix ? `prefixo "${auth.tokenPrefix.trim()}"` : 'sem prefixo'}) para os endpoints desta API.`
                : auth.hasToken
                  ? formatExpiryLabel(auth.expiresAt)
                  : 'Clique em "Testar / Renovar" ou faça uma chamada para gerar o primeiro token.'}
            </p>
            {auth.lastError && <p className="mt-1.5 text-[12.5px] text-[var(--danger)]">{auth.lastError}</p>}
          </div>

          {auth.type !== 'bearer_token' && (
            <div className="flex flex-wrap items-center gap-2">
              {auth.type === 'oauth2_authorization_code' && (
                <Button type="button" size="sm" variant="outline" loading={connecting} onClick={handleSaveAndConnectOAuth}>
                  <ExternalLink /> {auth.hasToken ? 'Reconectar OAuth' : 'Conectar OAuth'}
                </Button>
              )}
              {(auth.type !== 'oauth2_authorization_code' || auth.hasRefreshToken) && (
                <Button type="button" size="sm" variant="outline" loading={refreshing} onClick={handleSaveAndRefresh}>
                  <RefreshCw /> Testar / Renovar
                </Button>
              )}
              {auth.hasToken && (
                <Button type="button" size="sm" variant="ghost" loading={disconnecting} onClick={handleDisconnect}>
                  <Unplug /> Limpar token
                </Button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Card 1: Seletor de modo */}
      <SectionCard
        title="Método de autenticação"
        description="Defina como o Plugway obtém e renova tokens automaticamente para todos os endpoints desta API."
        icon={<KeyRound className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />}
      >
        <div className="grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label="Método de autenticação da API">
          {AUTH_MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={authType === m.value}
              onClick={() => setAuthType(m.value)}
              className={cn(
                'flex cursor-pointer flex-col gap-0.5 rounded-[var(--radius-control)] border p-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]',
                authType === m.value
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
                  : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]',
              )}
            >
              <span className="text-[13px] font-semibold text-[var(--title)]">{m.label}</span>
              <span className="text-[12px] text-[var(--muted)]">{m.hint}</span>
            </button>
          ))}
        </div>
      </SectionCard>

      {/* Card 2: Configuração específica do modo escolhido */}
      {authType !== 'none' && (
        <SectionCard title={providerTitle} description={providerDescription}>
          {/* MODO 0: Bearer Token fixo no cabeçalho */}
          {authType === 'bearer_token' && (
            <>
              <FormField
                id="bt-token"
                label="Bearer Token"
                required={!hasBearerToken}
                hint={
                  hasBearerToken
                    ? 'Token já salvo (cifrado). Deixe em branco para manter ou cole um novo para substituir.'
                    : 'Cole apenas o valor do token — o prefixo abaixo (ex.: "Bearer ") é adicionado automaticamente.'
                }
                error={errors.token}
              >
                <Input
                  type="password"
                  className="code-block"
                  placeholder={hasBearerToken ? '•••••••• (mantido)' : 'eyJhbGciOi... ou sk_live_...'}
                  value={bearerToken}
                  onChange={(e) => setBearerToken(e.target.value)}
                />
              </FormField>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField id="bt-header" label="Cabeçalho de destino" hint="Padrão: Authorization" error={errors.headerName}>
                  <Input className="code-block" value={headerName} onChange={(e) => setHeaderName(e.target.value)} />
                </FormField>
                <FormField id="bt-prefix" label="Prefixo" hint='Padrão: "Bearer " (com espaço) ou deixe vazio.'>
                  <Input className="code-block" value={tokenPrefix} onChange={(e) => setTokenPrefix(e.target.value)} />
                </FormField>
              </div>

              <div className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)] px-3.5 py-2.5 text-[12px] text-[var(--muted)]">
                <span className="font-medium text-[var(--title)]">Cabeçalho enviado nas requisições: </span>
                <code className="code-block text-[var(--title)]">
                  {(headerName.trim() || 'Authorization')}: {tokenPrefix}••••••••
                </code>
              </div>
            </>
          )}

          {/* MODO 1: OAuth 2.0 Client Credentials */}
          {authType === 'oauth2_client_credentials' && (
            <>
              <FormField id="cc-token-url" label="Token URL" required error={errors.tokenUrl}>
                <Input
                  className="code-block"
                  placeholder="https://auth.exemplo.com/oauth/token"
                  value={tokenUrl}
                  onChange={(e) => setTokenUrl(e.target.value)}
                />
              </FormField>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField id="cc-client-id" label="Client ID" required error={errors.clientId}>
                  <Input className="code-block" placeholder="client_id" value={clientId} onChange={(e) => setClientId(e.target.value)} />
                </FormField>
                <FormField
                  id="cc-client-secret"
                  label="Client Secret"
                  optional
                  hint={hasClientSecret ? 'Já salvo (cifrado). Deixe em branco para manter.' : undefined}
                  error={errors.clientSecret}
                >
                  <Input
                    type="password"
                    className="code-block"
                    placeholder={hasClientSecret ? '•••••••• (mantido)' : 'client_secret'}
                    value={clientSecret}
                    onChange={(e) => setClientSecret(e.target.value)}
                  />
                </FormField>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <FormField id="cc-scope" label="Scopes" optional hint="Separados por espaço.">
                  <Input className="code-block" placeholder="read write" value={scope} onChange={(e) => setScope(e.target.value)} />
                </FormField>
                <FormField id="cc-audience" label="Audience" optional hint="Auth0 / OIDC (opcional).">
                  <Input className="code-block" placeholder="https://api.exemplo.com" value={audience} onChange={(e) => setAudience(e.target.value)} />
                </FormField>
                <FormField id="cc-auth-method" label="Envio das credenciais">
                  <SearchSelect className={SELECT_CLS} value={clientAuthMethod} onValueChange={(nextValue) => setClientAuthMethod(nextValue as 'body' | 'basic')}>
                    <option value="body">Form body (client_id / secret)</option>
                    <option value="basic">Header Basic Auth</option>
                  </SearchSelect>
                </FormField>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <FormField id="cc-tok-path" label="Caminho do token" hint="Padrão: access_token">
                  <Input className="code-block" value={tokenPath} onChange={(e) => setTokenPath(e.target.value)} />
                </FormField>
                <FormField id="cc-exp-path" label="Campo expires_in" hint="Padrão: expires_in">
                  <Input className="code-block" value={expiresInPath} onChange={(e) => setExpiresInPath(e.target.value)} />
                </FormField>
                <FormField id="cc-ttl" label="TTL padrão (seg)" hint="Se não vier expires_in">
                  <Input type="number" min={0} value={fallbackTtlSec} onChange={(e) => setFallbackTtlSec(e.target.value)} />
                </FormField>
              </div>

              <FormField id="cc-extra" label="Parâmetros extras" optional hint="Um por linha no formato chave=valor.">
                <Textarea
                  rows={2}
                  className="code-block text-[12px]"
                  placeholder="resource=https://api.exemplo.com"
                  value={extraParamsText}
                  onChange={(e) => setExtraParamsText(e.target.value)}
                />
              </FormField>
            </>
          )}

          {/* MODO 2: Endpoint de Token Customizado */}
          {authType === 'custom_token' && (
            <>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setCustomSource('endpoint')}
                  className={cn(
                    'cursor-pointer rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors',
                    customSource === 'endpoint'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)]',
                  )}
                >
                  Usar endpoint já cadastrado
                </button>
                <button
                  type="button"
                  onClick={() => setCustomSource('direct')}
                  className={cn(
                    'cursor-pointer rounded-full border px-3 py-1.5 text-[12.5px] font-medium transition-colors',
                    customSource === 'direct'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)]',
                  )}
                >
                  Configurar URL de login diretamente
                </button>
              </div>

              {customSource === 'endpoint' ? (
                <>
                  <FormField
                    id="ct-ep"
                    label="Endpoint que gera o token"
                    required
                    hint="Esse endpoint não herdará o token da API (evita loop) e usará seus próprios headers/secrets."
                    error={errors.authEndpointId}
                  >
                    <SearchSelect className={SELECT_CLS} value={authEndpointId} onValueChange={(nextValue) => setAuthEndpointId(nextValue)}>
                      <option value="">Selecione um endpoint…</option>
                      {sortedEndpoints.map((ep) => (
                        <option key={ep.id} value={ep.id}>
                          [{ep.method}] {ep.name} ({ep.slug}){ep.serviceId === service.id ? ' — desta API' : ''}
                        </option>
                      ))}
                    </SearchSelect>
                  </FormField>
                  <FormField
                    id="ct-req-body"
                    label="Body JSON para enviar ao endpoint"
                    optional
                    hint={
                      hasRequestBody
                        ? 'Body já salvo cifrado. Deixe em branco para manter.'
                        : 'Opcional — ex.: {"email":"...", "password":"..."} (armazenado cifrado).'
                    }
                  >
                    <Textarea
                      rows={3}
                      className="code-block text-[12px]"
                      placeholder={hasRequestBody ? '(body cifrado mantido — digite para substituir)' : '{"grant_type": "password", "username": "..."}'}
                      value={requestBody}
                      onChange={(e) => setRequestBody(e.target.value)}
                    />
                  </FormField>
                </>
              ) : (
                <>
                  <div className="grid gap-4 sm:grid-cols-[120px_1fr]">
                    <FormField id="ct-method" label="Método">
                      <SearchSelect className={SELECT_CLS} value={customMethod} onValueChange={(nextValue) => setCustomMethod(nextValue as HttpMethod)}>
                        {METHODS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </SearchSelect>
                    </FormField>
                    <FormField id="ct-url" label="URL de geração de token" required error={errors.tokenUrl}>
                      <Input
                        className="code-block"
                        placeholder="https://api.exemplo.com/v1/auth/login"
                        value={tokenUrl}
                        onChange={(e) => setTokenUrl(e.target.value)}
                      />
                    </FormField>
                  </div>

                  <div className="grid gap-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-medium text-[var(--title)]">Cabeçalhos da requisição de login</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setCustomHeaders((prev) => [...prev, { name: '', value: '', secret: true }])}
                      >
                        <Plus /> Header
                      </Button>
                    </div>
                    {customHeaders.map((h, i) => (
                      <div key={i} className="grid items-center gap-2 sm:grid-cols-[1fr_1.4fr_auto_auto]">
                        <Input
                          className="code-block h-8 text-[12px]"
                          placeholder="X-Api-Key"
                          value={h.name}
                          onChange={(e) =>
                            setCustomHeaders((prev) => prev.map((row, idx) => (idx === i ? { ...row, name: e.target.value } : row)))
                          }
                        />
                        <Input
                          type={h.secret ? 'password' : 'text'}
                          className="code-block h-8 text-[12px]"
                          placeholder={h.valueSet ? '•••••••• (mantido)' : 'Valor'}
                          value={h.value}
                          onChange={(e) =>
                            setCustomHeaders((prev) => prev.map((row, idx) => (idx === i ? { ...row, value: e.target.value } : row)))
                          }
                        />
                        <label className="flex cursor-pointer items-center gap-1 text-[11.5px] text-[var(--muted)]">
                          <Checkbox
                            checked={h.secret}
                            onCheckedChange={(v) =>
                              setCustomHeaders((prev) => prev.map((row, idx) => (idx === i ? { ...row, secret: Boolean(v) } : row)))
                            }
                          />
                          <Lock className="h-3 w-3" />
                        </label>
                        <IconButton
                          type="button"
                          aria-label="Remover header"
                          onClick={() => setCustomHeaders((prev) => prev.filter((_, idx) => idx !== i))}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </IconButton>
                      </div>
                    ))}
                  </div>

                  <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
                    <FormField id="ct-body-fmt" label="Formato do body">
                      <SearchSelect className={SELECT_CLS} value={bodyFormat} onValueChange={(nextValue) => setBodyFormat(nextValue as 'json' | 'form' | 'none')}>
                        <option value="json">JSON</option>
                        <option value="form">Form URL-Encoded</option>
                        <option value="none">Sem body</option>
                      </SearchSelect>
                    </FormField>
                    {bodyFormat !== 'none' && (
                      <FormField
                        id="ct-body"
                        label="Corpo (armazenado cifrado)"
                        hint={hasDirectBody ? 'Body já salvo cifrado. Deixe em branco para manter.' : undefined}
                      >
                        <Textarea
                          rows={3}
                          className="code-block text-[12px]"
                          placeholder={
                            hasDirectBody
                              ? '(body cifrado mantido — digite para substituir)'
                              : bodyFormat === 'form'
                                ? 'client_id=abc&client_secret=xyz'
                                : '{"apiKey": "..."}'
                          }
                          value={directBody}
                          onChange={(e) => setDirectBody(e.target.value)}
                        />
                      </FormField>
                    )}
                  </div>
                </>
              )}

              <div className="grid gap-4 border-t border-[var(--border)] pt-4 sm:grid-cols-2 lg:grid-cols-4">
                <FormField
                  id="ct-tok-path"
                  label="Caminho JSON do token"
                  required
                  hint="Ex.: access_token, data.token ou $raw"
                  error={errors.tokenPath}
                >
                  <Input className="code-block" placeholder="data.token" value={tokenPath} onChange={(e) => setTokenPath(e.target.value)} />
                </FormField>
                <FormField id="ct-exp-in" label="Campo expires_in (seg)" optional hint="Opcional (JWT exp é lido auto).">
                  <Input className="code-block" placeholder="expires_in" value={expiresInPath} onChange={(e) => setExpiresInPath(e.target.value)} />
                </FormField>
                <FormField id="ct-exp-at" label="Campo expires_at" optional hint="ISO ou epoch.">
                  <Input className="code-block" placeholder="expires_at" value={expiresAtPath} onChange={(e) => setExpiresAtPath(e.target.value)} />
                </FormField>
                <FormField id="ct-ttl" label="TTL padrão (seg)" hint="Fallback se sem expiração.">
                  <Input type="number" min={0} value={fallbackTtlSec} onChange={(e) => setFallbackTtlSec(e.target.value)} />
                </FormField>
              </div>
            </>
          )}

          {/* MODO 3: OAuth 2.0 Authorization Code */}
          {authType === 'oauth2_authorization_code' && (
            <>
              {auth?.callbackUrl && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)] px-3.5 py-2.5 text-[12px]">
                  <div className="min-w-0 flex-1">
                    <span className="block font-medium text-[var(--title)]">Redirect / Callback URI (cadastre no provedor OAuth)</span>
                    <code className="code-block block truncate text-[var(--muted)]">{auth.callbackUrl}</code>
                  </div>
                  <CopyButton value={auth.callbackUrl} label="Copiar URI" />
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField id="ac-auth-url" label="Authorization URL" required error={errors.authorizationUrl}>
                  <Input
                    className="code-block"
                    placeholder="https://accounts.exemplo.com/oauth/authorize"
                    value={authorizationUrl}
                    onChange={(e) => setAuthorizationUrl(e.target.value)}
                  />
                </FormField>
                <FormField id="ac-token-url" label="Token URL" required error={errors.tokenUrl}>
                  <Input
                    className="code-block"
                    placeholder="https://accounts.exemplo.com/oauth/token"
                    value={tokenUrl}
                    onChange={(e) => setTokenUrl(e.target.value)}
                  />
                </FormField>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField id="ac-client-id" label="Client ID" required error={errors.clientId}>
                  <Input className="code-block" placeholder="client_id" value={clientId} onChange={(e) => setClientId(e.target.value)} />
                </FormField>
                <FormField
                  id="ac-client-secret"
                  label="Client Secret"
                  optional
                  hint={hasClientSecret ? 'Já salvo (cifrado). Deixe em branco para manter.' : 'Opcional para clientes públicos PKCE.'}
                >
                  <Input
                    type="password"
                    className="code-block"
                    placeholder={hasClientSecret ? '•••••••• (mantido)' : 'client_secret'}
                    value={clientSecret}
                    onChange={(e) => setClientSecret(e.target.value)}
                  />
                </FormField>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField id="ac-scopes" label="Scopes" optional hint="Separados por espaço.">
                  <Input className="code-block" placeholder="offline_access api.read" value={scope} onChange={(e) => setScope(e.target.value)} />
                </FormField>
                <FormField id="ac-auth-method" label="Envio no Token URL">
                  <SearchSelect className={SELECT_CLS} value={clientAuthMethod} onValueChange={(nextValue) => setClientAuthMethod(nextValue as 'body' | 'basic')}>
                    <option value="body">Form body (client_id / secret)</option>
                    <option value="basic">Header Basic Auth</option>
                  </SearchSelect>
                </FormField>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-[var(--title)]">
                  <Checkbox checked={usePkce} onCheckedChange={(v) => setUsePkce(Boolean(v))} />
                  Usar PKCE (S256 — recomendado)
                </label>
              </div>

              <FormField
                id="ac-extra"
                label="Parâmetros extras na autorização"
                optional
                hint="Um por linha (ex.: access_type=offline e prompt=consent para Google)."
              >
                <Textarea
                  rows={2}
                  className="code-block text-[12px]"
                  placeholder={'access_type=offline\nprompt=consent'}
                  value={extraParamsText}
                  onChange={(e) => setExtraParamsText(e.target.value)}
                />
              </FormField>
            </>
          )}
        </SectionCard>
      )}

      {/* Card 3: Injeção & Renovação Automática (apenas para modos dinâmicos com renovação) */}
      {authType !== 'none' && authType !== 'bearer_token' && (
        <SectionCard
          title="Injeção nos endpoints e renovação inteligente"
          description="Como o token obtido é enviado nas chamadas dos endpoints desta API e quando renovar automaticamente."
          icon={<ShieldCheck className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />}
        >
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="inj-header" label="Cabeçalho de destino" error={errors.headerName}>
              <Input className="code-block" value={headerName} onChange={(e) => setHeaderName(e.target.value)} />
            </FormField>
            <FormField id="inj-prefix" label="Prefixo" hint='Ex.: "Bearer " (com espaço) ou vazio.'>
              <Input className="code-block" value={tokenPrefix} onChange={(e) => setTokenPrefix(e.target.value)} />
            </FormField>
            <FormField id="inj-margin" label="Renovar antes de expirar (seg)" hint="Margem proativa (padrão 60s).">
              <Input type="number" min={0} max={3600} value={refreshMarginSec} onChange={(e) => setRefreshMarginSec(e.target.value)} />
            </FormField>
          </div>
          <div className="flex flex-wrap items-center gap-5 pt-1">
            <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-[var(--title)]">
              <Checkbox checked={retryOn401} onCheckedChange={(v) => setRetryOn401(Boolean(v))} />
              Renovar e tentar novamente (1x) ao receber HTTP 401
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-[12.5px] text-[var(--title)]">
              <Checkbox checked={retryOn403} onCheckedChange={(v) => setRetryOn403(Boolean(v))} />
              Também renovar ao receber HTTP 403
            </label>
          </div>
        </SectionCard>
      )}

      {error && <ErrorState message={error} />}

      {/* Barra de ações */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] px-5 py-3.5">
        <div>
          {backHref ? (
            <Button type="button" variant="outline" asChild>
              <Link href={backHref}>
                <ArrowLeft className="h-3.5 w-3.5" /> Voltar
              </Link>
            </Button>
          ) : onCancel ? (
            <Button type="button" variant="outline" onClick={onCancel}>
              Fechar
            </Button>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {authType === 'oauth2_authorization_code' && (
            <Button type="button" variant="outline" loading={connecting} onClick={handleSaveAndConnectOAuth}>
              <ExternalLink /> Salvar e conectar OAuth
            </Button>
          )}
          {(authType === 'oauth2_client_credentials' || authType === 'custom_token') && (
            <Button type="button" variant="outline" loading={refreshing} onClick={handleSaveAndRefresh}>
              <RefreshCw /> Salvar e testar token
            </Button>
          )}
          <Button type="submit" loading={saving}>
            {isSavedSameType ? 'Salvar alterações' : 'Salvar autenticação'}
          </Button>
        </div>
      </div>
    </form>
  );
}
