'use client';

import Link from 'next/link';
import { MotionConfig } from 'motion/react';
import { use, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowUpCircle,
  ExternalLink,
  KeyRound,
  Link2,
  Link2Off,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  Trash2,
  Webhook,
  Wrench,
} from 'lucide-react';
import { toast } from 'react-toastify';
import { ConfigFields, HeaderFields, type HeaderRow } from '@/components/config-fields';
import { ConnectorLogo, ConnectorLogoField } from '@/components/connector-logo';
import { CopyButton } from '@/components/copy-button';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { ConnectorGuides, SetupGuide, hasGuides } from '@/components/connector-guides';
import { OAuthClientFields, validateRequiredOAuthClient, type OAuthClientValue } from '@/components/oauth-client-fields';
import { PageHeader } from '@/components/page-header';
import { CallStatusBadge, HttpMethodBadge, InstallationStatusBadge, TRANSPORT_LABEL } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { CodeCopyField } from '@/components/ui/code-copy-field';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { DataTableSection, usePagination } from '@/components/ui/data-table';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import ConnectorLoading from '../loading';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ApiError, api, errorMessage, fieldErrors } from '@/lib/api';
import { formatDate, relativeTime, useApi } from '@/lib/hooks';
import type { CallLog, InstallationDetail, OAuthRegistrationInfo, RestEndpointSummary, Tool } from '@/lib/types';

const OAUTH_CLIENT_REQUIRED = 'oauth_client_required';

function isOAuthClientRequired(err: unknown) {
  return err instanceof ApiError && err.code === OAUTH_CLIENT_REQUIRED;
}

type DiagnosticKind = 'needs_auth' | 'no_dcr' | 'unauthorized' | 'not_found' | 'network' | 'generic';

function classifyError(inst: InstallationDetail): DiagnosticKind | null {
  if (inst.status === 'ok' || inst.status === 'disabled' || inst.status === 'pending') return null;
  if (inst.status === 'needs_auth') return 'needs_auth';
  const raw = inst.lastError ?? '';
  // Erros sanitizados (RN-OC-003) começam com um código estável; texto bruto fica para registros antigos.
  const code = /^([A-Z_]+):/.exec(raw)?.[1];
  if (code === 'OAUTH_CLIENT_REQUIRED') return 'no_dcr';
  if (code === 'UPSTREAM_UNAUTHORIZED') return 'unauthorized';
  if (code === 'UPSTREAM_NOT_FOUND') return 'not_found';
  if (code === 'UPSTREAM_TIMEOUT' || code === 'UPSTREAM_UNREACHABLE' || code === 'NETWORK_POLICY') return 'network';
  if (code) return 'generic';
  if (/does not support dynamic client registration|registration_endpoint|não aceita registro/i.test(raw)) {
    return 'no_dcr';
  }
  if (/\b(401|403)\b|unauthorized|forbidden|invalid.*(token|key|api.?key|auth)|missing.*auth/i.test(raw)) {
    return 'unauthorized';
  }
  if (/\b(404|405)\b|not found|method not allowed/i.test(raw)) {
    return 'not_found';
  }
  if (/fetch failed|enotfound|econnrefused|econnreset|etimedout|timeout|aborted|network/i.test(raw)) {
    return 'network';
  }
  return raw ? 'generic' : null;
}

function ConnectionDiagnosticBanner({
  inst,
  registration,
  busy,
  onAuthorize,
  onOpenConfig,
  onOpenOAuthClient,
  onSwitchAuth,
  onRetry,
}: {
  inst: InstallationDetail;
  registration?: OAuthRegistrationInfo;
  busy: string | null;
  onAuthorize: () => void;
  onOpenConfig: () => void;
  onOpenOAuthClient: () => void;
  onSwitchAuth: (mode: 'oauth' | 'headers') => void;
  onRetry: () => void;
}) {
  const kind = classifyError(inst);
  if (!kind) return null;

  const isCustomRemote = !inst.template && (inst.transport === 'http' || inst.transport === 'sse');
  const isWarning = kind === 'needs_auth';
  const needsClient = Boolean(registration?.needsClient);
  const providerName = registration?.guide?.name;

  let title = 'Não foi possível conectar';
  let explanation = 'Confira os dados de conexão na aba Configuração e tente novamente.';
  let steps: string[] = [];

  if (kind === 'needs_auth' && needsClient) {
    title = providerName ? `Configure seu app OAuth do ${providerName}` : 'Configure seu app OAuth para conectar';
    explanation = `${providerName ? `O ${providerName}` : 'Este provedor'} não aceita registro automático de cliente. Antes de autorizar, informe o Client ID${
      registration?.guide?.requiresSecret ? ' e o Client Secret' : ''
    } do seu app OAuth na aba Configuração (o passo a passo está lá).`;
  } else if (kind === 'needs_auth') {
    title = 'Autorização OAuth necessária';
    explanation =
      'Este conector usa OAuth 2.0. Clique em Autorizar agora para entrar na sua conta do provedor e liberar o acesso com segurança.';
  } else if (kind === 'no_dcr') {
    title = 'Este provedor exige configuração de cliente OAuth';
    explanation = inst.oauth?.clientMetadataUrl
      ? 'O servidor OAuth deste MCP não aceita registro automático de cliente (nem CIMD nem DCR). Para conectar, cadastre um app OAuth no provedor e informe o Client ID abaixo.'
      : 'O servidor não aceita registro dinâmico (DCR) e o registro automático CIMD exige o Plugway rodando em HTTPS. Em ambiente local, informe um Client ID/Secret manualmente.';
    steps = [
      'No painel do provedor, crie um app OAuth (Authorization Code + PKCE) usando a URL de callback abaixo.',
      'Copie o Client ID (e o Client Secret, se o provedor exigir) e salve em "Usar meu app OAuth".',
      'Depois clique em Autorizar para concluir a conexão.',
    ];
  } else if (kind === 'unauthorized') {
    if (isCustomRemote && inst.upstreamAuth === 'none') {
      title = 'Este servidor MCP exige autenticação';
      explanation =
        'O servidor recusou a conexão sem credenciais (HTTP 401/403). Escolha abaixo se ele usa login OAuth no navegador ou uma API Key / token via header HTTP.';
    } else if (inst.upstreamAuth === 'oauth') {
      title = 'A autorização OAuth expirou ou foi recusada';
      explanation = 'Refaça a autorização com sua conta do provedor ou revise os escopos / Client ID em Configuração.';
    } else {
      title = 'Credenciais recusadas pelo servidor MCP';
      explanation =
        'Verifique se a API Key, o token Bearer ou o nome do header configurado em Configuração está correto e ativo.';
    }
  } else if (kind === 'not_found') {
    title = 'Endpoint MCP não encontrado ou transporte incompatível';
    explanation =
      'O servidor respondeu 404/405. Confira se a URL aponta para o endpoint MCP (geralmente termina em /mcp ou /sse) e tente alternar entre Streamable HTTP e SSE.';
  } else if (kind === 'network') {
    title = 'Não foi possível alcançar o servidor MCP';
    explanation =
      'A conexão falhou ou expirou (timeout/DNS). Verifique se a URL está acessível publicamente e tente novamente.';
  }

  return (
    <div
      role="alert"
      className={
        isWarning
          ? 'rounded-[var(--radius-control)] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-4 py-3.5 text-[13px] text-[var(--title)]'
          : 'rounded-[var(--radius-control)] border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-3.5 text-[13px] text-[var(--title)]'
      }
    >
      <div className="flex items-start gap-3">
        {isWarning ? (
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" aria-hidden="true" />
        ) : (
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger)]" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1 space-y-2.5">
          <div>
            <p className={isWarning ? 'font-semibold text-[var(--title)]' : 'font-semibold text-[var(--danger)]'}>
              {title}
            </p>
            <p className="mt-0.5 text-[12.5px] leading-5 text-[var(--text)]">{explanation}</p>
          </div>

          {steps.length > 0 && (
            <ol className="list-decimal space-y-1 pl-4 text-[12.5px] leading-5 text-[var(--text)]">
              {steps.map((s, idx) => (
                <li key={idx}>{s}</li>
              ))}
            </ol>
          )}

          {kind === 'no_dcr' && inst.oauth?.callbackUrl && (
            <div className="max-w-xl">
              <p className="mb-1 text-[11.5px] font-medium text-[var(--muted)]">URL de callback do Plugway</p>
              <div className="flex items-center gap-2">
                <code className="code-block min-w-0 flex-1 truncate rounded-md border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12px] text-[var(--title)]">
                  {inst.oauth.callbackUrl}
                </code>
                <CopyButton value={inst.oauth.callbackUrl} />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {((kind === 'needs_auth' && !needsClient) || (kind === 'unauthorized' && inst.upstreamAuth === 'oauth')) && inst.oauth && (
              <Button size="sm" onClick={onAuthorize} loading={busy === 'oauth-start'}>
                <Link2 className="h-3.5 w-3.5" /> {kind === 'needs_auth' ? 'Autorizar agora' : 'Reautorizar agora'}
              </Button>
            )}

            {(kind === 'no_dcr' || (kind === 'needs_auth' && needsClient)) && inst.oauth && (
              <Button size="sm" onClick={onOpenOAuthClient}>
                <KeyRound className="h-3.5 w-3.5" /> Informar Client ID / Secret
              </Button>
            )}

            {kind === 'unauthorized' && isCustomRemote && inst.upstreamAuth === 'none' && (
              <>
                <Button size="sm" onClick={() => onSwitchAuth('oauth')} loading={busy === 'switch-oauth'}>
                  <Link2 className="h-3.5 w-3.5" /> Ativar OAuth 2.0
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => onSwitchAuth('headers')}
                  loading={busy === 'switch-headers'}
                >
                  <KeyRound className="h-3.5 w-3.5" /> Usar API Key / Header
                </Button>
              </>
            )}

            {kind === 'no_dcr' && isCustomRemote && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => onSwitchAuth('headers')}
                loading={busy === 'switch-headers'}
              >
                <KeyRound className="h-3.5 w-3.5" /> Trocar para API Key / Header
              </Button>
            )}

            {(kind === 'not_found' ||
              kind === 'network' ||
              kind === 'generic' ||
              (kind === 'unauthorized' && inst.upstreamAuth === 'headers')) && (
              <Button size="sm" variant="outline" onClick={onOpenConfig}>
                <Settings2 className="h-3.5 w-3.5" /> Abrir Configuração
              </Button>
            )}

            {kind !== 'needs_auth' && (
              <Button size="sm" variant="ghost" onClick={onRetry} loading={busy === 'refresh'}>
                <RefreshCw className="h-3.5 w-3.5" /> Tentar novamente
              </Button>
            )}
          </div>

          {inst.lastError && (
            <details className="pt-0.5 text-[12px] text-[var(--muted)]">
              <summary className="cursor-pointer select-none font-medium hover:text-[var(--title)]">
                Ver detalhe técnico do erro
              </summary>
              <p className="code-block mt-1.5 whitespace-pre-wrap break-words rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)]/80 px-2.5 py-2 text-[11.5px] text-[var(--text)]">
                {inst.lastError}
              </p>
            </details>
          )}
        </div>
      </div>
    </div>
  );
}

function ToolRow({ tool }: { tool: Tool }) {
  const props = Object.entries(tool.inputSchema?.properties ?? {});
  const required = new Set(tool.inputSchema?.required ?? []);
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-start gap-3 px-3 py-3 transition-colors hover:bg-[var(--surface-muted)]">
        <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--muted)]" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="code-block flex flex-wrap items-center gap-2 text-[13px] font-medium text-[var(--title)]">
            {tool.name}
            {tool.annotations?.readOnlyHint && <Badge variant="positive">leitura</Badge>}
            {tool.annotations?.destructiveHint && <Badge variant="destructive">destrutiva</Badge>}
          </span>
          {tool.description && (
            <span className="mt-0.5 line-clamp-2 block text-[12.5px] leading-5 text-[var(--muted)] group-open:line-clamp-none">
              {tool.description}
            </span>
          )}
        </span>
        <span className="shrink-0 text-[11.5px] text-[var(--muted)]">
          {props.length} parâmetro{props.length === 1 ? '' : 's'}
        </span>
      </summary>
      {(props.length > 0 || tool.instructions) && (
        <div className="mx-3 mb-3 ml-9 grid gap-2">
          {tool.instructions && (
            <pre className="code-block whitespace-pre-wrap rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-3 text-[11.5px] leading-5 text-[var(--text)]">
              {tool.instructions}
            </pre>
          )}
          {props.length > 0 && (
            <ul className="grid gap-1.5 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-3">
              {props.map(([k, v]) => (
                <li key={k} className="text-[12px] leading-5">
                  <span className="code-block font-medium text-[var(--title)]">{k}</span>
                  <span className="code-block text-[var(--muted)]"> {v.type ?? 'any'}</span>
                  {required.has(k) && <span className="ml-1.5 font-medium text-[var(--danger)]">obrigatório</span>}
                  {v.description && <span className="block text-[var(--muted)]">{v.description}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </details>
  );
}

function OAuthSection({
  inst,
  reload,
  registration,
  reloadRegistration,
  editing,
  onEditingChange,
}: {
  inst: InstallationDetail;
  reload: () => Promise<void>;
  registration?: OAuthRegistrationInfo;
  reloadRegistration: () => Promise<void>;
  editing: boolean;
  onEditingChange: (v: boolean) => void;
}) {
  const o = inst.oauth!;
  const manualRequired = registration?.mode === 'manual' && !o.templateClient;
  const needsClient = Boolean(registration?.needsClient);
  const showForm = editing || needsClient;
  const [client, setClient] = useState<OAuthClientValue>({
    clientId: o.clientId ?? '',
    clientSecret: '',
    scopes: o.scopes ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  async function connect() {
    setBusy('connect');
    try {
      const res = await api.post<{ authorizationUrl?: string }>(`/installations/${inst.id}/oauth/start`);
      if (res.authorizationUrl) {
        window.location.href = res.authorizationUrl;
        return;
      }
      toast.success('Conectado.');
      await reload();
    } catch (err) {
      if (isOAuthClientRequired(err)) {
        // O provedor exige app próprio: abre o formulário em vez de só avisar.
        onEditingChange(true);
        await reloadRegistration();
      }
      toast.error(errorMessage(err));
    }
    setBusy(null);
  }

  async function disconnect() {
    const ok = await confirmAction({
      title: `Desconectar ${inst.name}?`,
      description: 'Os tokens OAuth são apagados. O agente perde acesso até você autorizar novamente.',
      destructive: true,
      confirmLabel: 'Desconectar',
    });
    if (!ok) return;
    setBusy('disconnect');
    try {
      await api.post(`/installations/${inst.id}/oauth/disconnect`);
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setBusy(null);
  }

  async function saveClient(andAuthorize = false) {
    const localErrors = validateRequiredOAuthClient(client, {
      required: manualRequired,
      guide: registration?.guide,
      hasClientSecret: o.hasClientSecret && client.clientId.trim() === (o.clientId ?? ''),
    });
    if (Object.keys(localErrors).length) {
      setErrors(localErrors);
      return;
    }
    setBusy('save');
    setErrors({});
    try {
      await api.patch(`/installations/${inst.id}`, {
        oauthClient: client.clientId.trim()
          ? { clientId: client.clientId.trim(), ...(client.clientSecret ? { clientSecret: client.clientSecret } : {}) }
          : null,
        oauthScopes: client.scopes.trim(),
      });
      onEditingChange(false);
      await Promise.all([reload(), reloadRegistration()]);
      if (andAuthorize) {
        await connect();
        return;
      }
      toast.success('App OAuth salvo. Clique em Autorizar para conectar.');
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    }
    setBusy(null);
  }

  return (
    <section className="border-b border-[var(--border)] pb-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base leading-6 font-semibold text-[var(--title)]">Autenticação OAuth</h2>
          <p className="text-[12.5px] text-[var(--muted)]">
            {o.connected
              ? `Conectado${o.expiresAt ? ` · renova automaticamente (expira ${formatDate(o.expiresAt)})` : ''}`
              : needsClient
                ? 'Informe o Client ID / Secret do seu app OAuth para liberar a autorização.'
                : 'Autorize o Plugway a acessar sua conta neste provedor.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {o.connected && (
            <Button variant="outline" size="sm" onClick={disconnect} loading={busy === 'disconnect'}>
              <Link2Off /> Desconectar
            </Button>
          )}
          {!needsClient && (
            <Button size="sm" onClick={connect} loading={busy === 'connect'} variant={o.connected ? 'outline' : 'default'}>
              <Link2 /> {o.connected ? 'Reautorizar' : 'Autorizar'}
            </Button>
          )}
        </div>
      </div>

      {showForm ? (
        <div className="grid max-w-2xl gap-4 pt-2">
          <OAuthClientFields
            value={client}
            onChange={setClient}
            errors={errors}
            callbackUrl={o.callbackUrl}
            hasClientSecret={o.hasClientSecret}
            defaultScopes={o.defaultScopes}
            templateClient={o.templateClient}
            required={manualRequired}
            guide={registration?.guide}
          />
          <div className="flex justify-end gap-2">
            {!needsClient && (
              <Button variant="outline" size="sm" onClick={() => onEditingChange(false)}>
                Cancelar
              </Button>
            )}
            {needsClient ? (
              <Button size="sm" onClick={() => saveClient(true)} loading={busy === 'save' || busy === 'connect'}>
                <Link2 /> Salvar e autorizar
              </Button>
            ) : (
              <Button size="sm" onClick={() => saveClient()} loading={busy === 'save'}>
                Salvar client
              </Button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 text-[12.5px]">
          <span className="text-[var(--muted)]">
            Client:{' '}
            <span className="text-[var(--title)]">
              {o.clientId ? (
                <code className="code-block">{o.clientId}</code>
              ) : o.templateClient ? (
                'app OAuth do Plugway'
              ) : registration?.mode === 'cimd' ? (
                'automático (CIMD)'
              ) : registration?.mode === 'dcr' ? (
                'automático (registro dinâmico)'
              ) : o.clientMetadataUrl ? (
                'automático (CIMD / DCR)'
              ) : (
                'registro dinâmico (DCR)'
              )}
            </span>
            {o.scopes && (
              <>
                {' '}
                · escopos <code className="code-block text-[var(--title)]">{o.scopes}</code>
              </>
            )}
          </span>
          <Button variant="ghost" size="sm" onClick={() => onEditingChange(true)}>
            Usar meu app OAuth
          </Button>
        </div>
      )}
    </section>
  );
}

function ConfigSection({ inst, reload }: { inst: InstallationDetail; reload: () => Promise<void> }) {
  const schema = inst.template?.configSchema ?? [];
  const isCustomRemote = !inst.template && (inst.transport === 'http' || inst.transport === 'sse');
  const initialValues = useMemo(
    () => Object.fromEntries(Object.entries(inst.config.values).map(([k, v]) => [k, v ?? ''])) as Record<string, string>,
    [inst.config.values],
  );
  const [values, setValues] = useState(initialValues);
  const [headers, setHeaders] = useState<HeaderRow[]>(
    inst.config.headers.map((h) => ({ name: h.name, value: '', valueSet: h.valueSet })),
  );
  const [name, setName] = useState(inst.name);
  const [slug, setSlug] = useState(inst.slug);
  const [customLogoUrl, setCustomLogoUrl] = useState<string | null>(inst.customLogoUrl ?? null);
  const [url, setUrl] = useState(inst.url ?? '');
  const [transport, setTransport] = useState<'http' | 'sse'>(inst.transport === 'sse' ? 'sse' : 'http');
  const [upstreamAuth, setUpstreamAuth] = useState<'none' | 'headers' | 'oauth'>(inst.upstreamAuth);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      await api.patch(`/installations/${inst.id}`, {
        name,
        slug,
        logoUrl: customLogoUrl,
        ...(inst.template ? { values } : { url, ...(isCustomRemote ? { transport, upstreamAuth } : {}) }),
        ...(upstreamAuth === 'headers'
          ? { headers: headers.filter((h) => h.name.trim()).map(({ name, value }) => ({ name, value })) }
          : {}),
      });
      toast.success('Configuração salva.');
      await reload();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    }
    setSaving(false);
  }

  return (
    <form onSubmit={save} className="grid max-w-3xl gap-5" noValidate>
      <div>
        <h2 className="text-base leading-6 font-semibold text-[var(--title)]">Configuração geral</h2>
        <p className="mt-0.5 text-[12.5px] text-[var(--muted)]">
          Segredos ficam cifrados (AES-256-GCM) e nunca voltam para a interface.
        </p>
      </div>
      <ConnectorLogoField
        value={customLogoUrl}
        defaultLogoUrl={inst.template?.logoUrl}
        name={name || inst.name}
        transport={inst.transport}
        onChange={setCustomLogoUrl}
        error={errors.logoUrl}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="name" label="Nome" required error={errors.name}>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField
          id="slug"
          label="Slug"
          required
          hint="Alterar o slug pode afetar agentes configurados com o nome antigo."
          error={errors.slug}
        >
          <Input className="code-block" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} />
        </FormField>
      </div>
      {!inst.template && (
        <FormField id="url" label="URL do servidor" required error={errors.url}>
          <Input className="code-block" value={url} onChange={(e) => setUrl(e.target.value)} />
        </FormField>
      )}
      {isCustomRemote && (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="transport" label="Transporte">
            {(control) => (
              <SearchSelect {...control} value={transport} onValueChange={(value) => setTransport(value as typeof transport)}>
                <option value="http">Streamable HTTP (padrão)</option>
                <option value="sse">SSE (legado)</option>
              </SearchSelect>
            )}
          </FormField>
          <FormField id="upstream-auth" label="Autenticação">
            {(control) => (
              <SearchSelect {...control} value={upstreamAuth} onValueChange={(value) => setUpstreamAuth(value as typeof upstreamAuth)}>
                <option value="none">Sem autenticação</option>
                <option value="headers">Token ou chave de API</option>
                <option value="oauth">OAuth 2.0 (login no provedor)</option>
              </SearchSelect>
            )}
          </FormField>
        </div>
      )}
      {inst.template && (
        <ConfigFields
          schema={schema}
          values={values}
          onChange={setValues}
          errors={errors}
          secretKeysSet={inst.config.secretKeysSet}
        />
      )}
      {upstreamAuth === 'headers' && (
        <div className="grid gap-2">
          <p className="text-[13px] font-medium text-[var(--title)]">Headers</p>
          <HeaderFields rows={headers} onChange={setHeaders} />
        </div>
      )}
      <div className="flex justify-end">
        <Button type="submit" loading={saving}>
          Salvar alterações
        </Button>
      </div>
    </form>
  );
}

function RestEndpointsScopeSection({ inst, reload }: { inst: InstallationDetail; reload: () => Promise<void> }) {
  const endpoints = useApi<RestEndpointSummary[]>('/rest-endpoints');
  const initialIds = inst.endpointIds ?? [];
  const [restrict, setRestrict] = useState(initialIds.length > 0);
  const [selected, setSelected] = useState<string[]>(initialIds);
  const [saving, setSaving] = useState(false);

  async function saveScope() {
    setSaving(true);
    try {
      await api.patch(`/installations/${inst.id}`, { endpointIds: restrict ? selected : [] });
      toast.success('Escopo de endpoints salvo.');
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setSaving(false);
  }

  return (
    <section className="grid max-w-3xl gap-4 border-b border-[var(--border)] pb-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base leading-6 font-semibold text-[var(--title)]">Endpoints expostos por este conector</h2>
          <p className="text-[12.5px] text-[var(--muted)]">
            Expõe os endpoints das suas APIs para os agentes.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/endpoints">
              <Webhook /> Gerenciar APIs
            </Link>
          </Button>
          <Button size="sm" asChild>
            <Link href="/endpoints/new">
              <Plus /> Novo endpoint
            </Link>
          </Button>
        </div>
      </div>

      <label className="flex cursor-pointer items-center gap-2.5 text-[13px] font-medium text-[var(--title)]">
        <Checkbox checked={!restrict} onCheckedChange={(v) => setRestrict(!v)} />
        Liberar todos os endpoints ativos ({endpoints.data?.filter((e) => e.enabled).length ?? 0} ativos)
      </label>

      {restrict && (
        endpoints.data && endpoints.data.length > 0 ? (
          <ul className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
            {endpoints.data.map((ep) => (
              <li key={ep.id}>
                <label className="flex cursor-pointer items-center gap-3 px-2 py-2 hover:bg-[var(--surface-muted)]">
                  <Checkbox
                    checked={selected.includes(ep.id)}
                    onCheckedChange={(v) =>
                      setSelected((prev) => (v ? [...prev, ep.id] : prev.filter((id) => id !== ep.id)))
                    }
                  />
                  <HttpMethodBadge method={ep.method} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-[var(--title)]">{ep.name}</span>
                    <span className="code-block block truncate text-[11.5px] text-[var(--muted)]">
                      {ep.slug} · {ep.url}
                    </span>
                  </span>
                  {!ep.enabled && <Badge variant="neutral">Desativado</Badge>}
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[12.5px] text-[var(--muted)]">Nenhum endpoint cadastrado ainda.</p>
        )
      )}

      <div className="flex justify-end">
        <Button type="button" size="sm" onClick={saveScope} loading={saving}>
          Salvar escopo
        </Button>
      </div>
    </section>
  );
}

export default function InstallationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const search = useSearchParams();
  const { data: inst, error, loading, reload } = useApi<InstallationDetail>(`/installations/${id}`);
  const logs = useApi<{ items: CallLog[] }>(`/logs?installationId=${id}&limit=50`);
  const callsPager = usePagination(logs.data?.items ?? [], {
    resetKey: id,
    itemLabel: 'chamadas',
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [activeTab, setActiveTab] = useState<'tools' | 'config' | 'calls' | 'guide' | null>(null);
  const [editingOAuth, setEditingOAuth] = useState(false);
  const registration = useApi<OAuthRegistrationInfo>(
    inst?.upstreamAuth === 'oauth' ? `/installations/${id}/oauth/registration` : null,
  );

  useEffect(() => {
    if (search.get('oauth') === 'ok') {
      toast.success('Conta conectada com sucesso.');
      router.replace(`/installations/${id}`);
    }
  }, [search, router, id]);

  useEffect(() => {
    if (inst?.status !== 'pending') return;
    const t = setTimeout(() => void reload(), 4000);
    return () => clearTimeout(t);
  }, [inst, reload]);

  async function run(kind: 'refresh' | 'upgrade') {
    setBusy(kind);
    try {
      await api.post(`/installations/${id}/${kind}`);
      toast.success(kind === 'refresh' ? 'Ferramentas atualizadas.' : 'Atualizado para a nova versão.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
    await reload();
    setBusy(null);
  }

  async function startOAuthNow() {
    setBusy('oauth-start');
    try {
      const res = await api.post<{ authorizationUrl?: string }>(`/installations/${id}/oauth/start`);
      if (res.authorizationUrl) {
        window.location.href = res.authorizationUrl;
        return;
      }
      toast.success('Conectado.');
      await reload();
    } catch (err) {
      if (isOAuthClientRequired(err)) {
        setActiveTab('config');
        setEditingOAuth(true);
        await registration.reload();
      }
      toast.error(errorMessage(err));
    }
    setBusy(null);
  }

  async function switchAuthMode(mode: 'oauth' | 'headers') {
    setBusy(`switch-${mode}`);
    try {
      await api.patch(`/installations/${id}`, { upstreamAuth: mode });
      toast.success(
        mode === 'oauth'
          ? 'Autenticação alterada para OAuth 2.0. Clique em Autorizar para conectar.'
          : 'Autenticação alterada para Headers HTTP. Informe sua API Key / token abaixo.',
      );
      setActiveTab('config');
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setBusy(null);
  }

  async function remove() {
    const ok = await confirmAction({
      title: `Desinstalar ${inst?.name}?`,
      description: 'Este conector sai de todas as credenciais. Agentes que chamam este slug passam a receber erro.',
      destructive: true,
      confirmLabel: 'Desinstalar',
    });
    if (!ok) return;
    try {
      await api.del(`/installations/${id}`);
      toast.success('Conector desinstalado.');
      router.push('/installations');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !inst) return <ConnectorLoading />;

  const tools = inst.tools.filter((t) => !q || `${t.name} ${t.description ?? ''}`.toLowerCase().includes(q.toLowerCase()));
  const defaultTab: 'tools' | 'config' | 'calls' =
    inst.status === 'needs_auth' || (inst.status === 'error' && inst.tools.length === 0) ? 'config' : 'tools';
  const showGuide = hasGuides(inst.template);
  const currentTab = activeTab === 'guide' && !showGuide ? defaultTab : (activeTab ?? defaultTab);
  // RN-OC-012: valores inseridos pelo sistema nos marcadores do guia.
  const guideVars = { callbackUrl: inst.oauth?.callbackUrl, clientMetadataUrl: inst.oauth?.clientMetadataUrl };

  return (
    <MotionConfig reducedMotion="user">
      <PageHeader
        title={
          <span className="inline-flex max-w-full items-center gap-3">
            <ConnectorLogo
              logoUrl={inst.logoUrl ?? inst.template?.logoUrl}
              name={inst.name}
              transport={inst.transport}
              size="md"
            />
            <span className="min-w-0 break-words">{inst.name}</span>
          </span>
        }
        breadcrumbs={[
          { label: 'Conectores', href: '/installations' },
          { label: inst.name },
        ]}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <InstallationStatusBadge status={inst.status} />
            <span className="code-block">{inst.slug}</span>·<span>{TRANSPORT_LABEL[inst.transport]}</span>·
            <span className="code-block truncate">
              {inst.transport === 'builtin' ? 'Nativo Plugway · APIs REST' : (inst.template?.packageRef ?? inst.url)}
            </span>
          </span>
        }
      >
        <Button variant="outline" onClick={() => run('refresh')} loading={busy === 'refresh'}>
          <RefreshCw /> Atualizar ferramentas
        </Button>
      </PageHeader>

      <div className="mb-5 grid grid-cols-[minmax(0,1fr)] gap-3">
        <ConnectionDiagnosticBanner
          inst={inst}
          registration={registration.data}
          busy={busy}
          onAuthorize={startOAuthNow}
          onOpenConfig={() => setActiveTab('config')}
          onOpenOAuthClient={() => {
            setActiveTab('config');
            setEditingOAuth(true);
          }}
          onSwitchAuth={switchAuthMode}
          onRetry={() => run('refresh')}
        />
        {/* RN-OC-013: guia de configuração do autor quando o conector precisa de ação. */}
        {inst.template?.setupGuide && (classifyError(inst) || registration.data?.needsClient) && (
          <SetupGuide source={inst.template.setupGuide} vars={guideVars} />
        )}
        {inst.status === 'pending' && (
          <div
            role="status"
            className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-warm)]/60 px-4 py-3 text-[13px] text-[var(--title)]"
          >
            Iniciando o conector e descobrindo as ferramentas. Pacotes novos podem levar até um minuto na primeira vez.
          </div>
        )}
        {inst.newerVersion && (
          <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-control)] border border-[var(--info-border)] bg-[var(--info-soft)] px-4 py-3 text-[13px]">
            <ArrowUpCircle className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            <span className="flex-1">
              {inst.newerVersion.official ? (
                <>Há um <strong>conector oficial</strong> para este MCP, com o app OAuth do Plugway. Ao atualizar, você autoriza de novo.</>
              ) : (
                <>
                  Nova versão aprovada:{' '}
                  <code className="code-block">{inst.newerVersion.packageRef ?? inst.newerVersion.url}</code>
                </>
              )}
            </span>
            <Button size="sm" onClick={() => run('upgrade')} loading={busy === 'upgrade'}>
              Atualizar
            </Button>
          </div>
        )}
      </div>

      <Tabs value={currentTab} onValueChange={(v) => setActiveTab(v as 'tools' | 'config' | 'calls' | 'guide')}>
        <TabsList aria-label="Seções do conector" className={`mb-5 grid h-auto w-full ${showGuide ? 'grid-cols-2' : 'grid-cols-3'} rounded-lg p-1 sm:inline-flex sm:w-fit [&>button]:h-11 [&>button]:rounded-md [&>button]:px-1 sm:[&>button]:h-8 sm:[&>button]:px-3`}>
          <TabsTrigger value="tools">Ferramentas</TabsTrigger>
          <TabsTrigger value="config">Configuração</TabsTrigger>
          <TabsTrigger value="calls">Chamadas</TabsTrigger>
          {showGuide && <TabsTrigger value="guide">Guia</TabsTrigger>}
        </TabsList>

        {showGuide && inst.template && (
          <TabsContent value="guide">
            <ConnectorGuides
              name={inst.name}
              setupGuide={inst.template.setupGuide}
              usageGuide={inst.template.usageGuide}
              videoUrl={inst.template.videoUrl}
              vars={guideVars}
            />
          </TabsContent>
        )}

        <TabsContent value="tools">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12.5px] text-[var(--muted)]">
              Descobertas {relativeTime(inst.toolsRefreshedAt)} · expostas via{' '}
              <code className="code-block text-[var(--title)]">list_mcp_tools({`{ mcp: "${inst.slug}" }`})</code>
            </p>
            {inst.tools.length > 5 && (
              <div className="relative w-full sm:w-64">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]"
                  aria-hidden="true"
                />
                <Input
                  aria-label="Filtrar ferramentas"
                  placeholder="Filtrar ferramentas…"
                  className="pl-8"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
            )}
          </div>

          {inst.tools.length ? (
            <div className="divide-y divide-[var(--border)] border-y border-[var(--border)] bg-[var(--surface)]/75">
              {tools.map((t) => (
                <ToolRow key={t.name} tool={t} />
              ))}
              {!tools.length && (
                <p className="py-8 text-center text-[13px] text-[var(--muted)]">
                  Nenhuma ferramenta encontrada com &ldquo;{q}&rdquo;.
                </p>
              )}
            </div>
          ) : (
            <EmptyState
              icon={Wrench}
              title="Nenhuma ferramenta descoberta"
              description={
                inst.status === 'pending'
                  ? 'Aguarde a primeira conexão terminar.'
                  : 'Verifique a configuração/autenticação e clique em Atualizar ferramentas.'
              }
            />
          )}
        </TabsContent>

        <TabsContent value="config" className="max-w-3xl [&>div]:space-y-6">
          {inst.oauth && (
            <OAuthSection
              inst={inst}
              reload={reload}
              registration={registration.data}
              reloadRegistration={registration.reload}
              editing={editingOAuth}
              onEditingChange={setEditingOAuth}
            />
          )}
          {inst.transport === 'builtin' && <RestEndpointsScopeSection key={inst.updatedAt} inst={inst} reload={reload} />}
          <ConfigSection key={inst.updatedAt} inst={inst} reload={reload} />
          <div className="flex items-center gap-2 border-t border-[var(--border)] pt-4 text-[12px] text-[var(--muted)]">
            <span>ID do conector:</span>
            <CodeCopyField value={inst.id} ariaLabel="Copiar ID do conector" />
          </div>
          <Button variant="destructive-outline" onClick={remove}><Trash2 /> Desinstalar conector</Button>
        </TabsContent>

        <TabsContent value="calls">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-[12.5px] text-[var(--muted)]">Últimas chamadas recebidas por este conector.</p>
            <Link
              href={`/logs?installationId=${inst.id}`}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent)] hover:underline"
            >
              Ver histórico completo <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>
          {logs.data?.items.length ? (
            <DataTableSection pagination={callsPager.pagination}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Quando</TableHead>
                    <TableHead>Ferramenta</TableHead>
                    <TableHead>Credencial</TableHead>
                    <TableHead className="text-right">Duração</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {callsPager.pageItems.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="whitespace-nowrap text-[var(--muted)]">{relativeTime(l.createdAt)}</TableCell>
                      <TableCell className="code-block text-[var(--title)]">{l.tool}</TableCell>
                      <TableCell className="text-[var(--muted)]">{l.grantName ?? '—'}</TableCell>
                      <TableCell className="tabular text-right">{l.durationMs} ms</TableCell>
                      <TableCell>
                        <CallStatusBadge status={l.status} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </DataTableSection>
          ) : (
            <p className="border-y border-[var(--border)] py-8 text-center text-[13px] text-[var(--muted)]">
              Sem chamadas registradas ainda.
            </p>
          )}
        </TabsContent>
      </Tabs>
    </MotionConfig>
  );
}
