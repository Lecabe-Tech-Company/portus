'use client';

import Link from 'next/link';
import { use, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowUpCircle, ExternalLink, Link2, Link2Off, Plus, RefreshCw, Search, Trash2, Webhook, Wrench } from 'lucide-react';
import { toast } from 'react-toastify';
import { ConfigFields, HeaderFields, type HeaderRow } from '@/components/config-fields';
import { CopyButton } from '@/components/copy-button';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { OAuthClientFields, type OAuthClientValue } from '@/components/oauth-client-fields';
import { PageHeader } from '@/components/page-header';
import { Panel, PanelHead } from '@/components/panel';
import { CallStatusBadge, HttpMethodBadge, InstallationStatusBadge, TRANSPORT_LABEL } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { formatDate, relativeTime, useApi } from '@/lib/hooks';
import type { CallLog, InstallationDetail, RestEndpointSummary, Tool } from '@/lib/types';

function ToolRow({ tool }: { tool: Tool }) {
  const props = Object.entries(tool.inputSchema?.properties ?? {});
  const required = new Set(tool.inputSchema?.required ?? []);
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-start gap-3 px-5 py-3 transition-colors hover:bg-[var(--surface-muted)]">
        <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--muted)]" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="code-block flex items-center gap-2 text-[13px] font-medium text-[var(--title)]">
            {tool.name}
            {tool.annotations?.readOnlyHint && <Badge variant="positive">leitura</Badge>}
            {tool.annotations?.destructiveHint && <Badge variant="destructive">destrutiva</Badge>}
          </span>
          {tool.description && <span className="mt-0.5 line-clamp-2 block text-[12.5px] leading-5 text-[var(--muted)] group-open:line-clamp-none">{tool.description}</span>}
        </span>
        <span className="shrink-0 text-[11.5px] text-[var(--placeholder)]">{props.length} parâmetros</span>
      </summary>
      {(props.length > 0 || tool.instructions) && (
        <div className="mx-5 mb-3 ml-11 grid gap-2">
          {tool.instructions && (
            <pre className="code-block whitespace-pre-wrap rounded-md border border-[var(--border)] bg-[var(--surface-footer)] p-3 text-[11.5px] leading-5 text-[var(--text)]">
              {tool.instructions}
            </pre>
          )}
          {props.length > 0 && (
            <ul className="grid gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface-footer)] p-3">
              {props.map(([k, v]) => (
                <li key={k} className="text-[12px] leading-5">
                  <span className="code-block font-medium text-[var(--title)]">{k}</span>
                  <span className="code-block text-[var(--placeholder)]"> {v.type ?? 'any'}</span>
                  {required.has(k) && <span className="ml-1.5 text-[var(--danger)]">obrigatório</span>}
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

function OAuthPanel({ inst, reload }: { inst: InstallationDetail; reload: () => Promise<void> }) {
  const o = inst.oauth!;
  const [client, setClient] = useState<OAuthClientValue>({ clientId: o.clientId ?? '', clientSecret: '', scopes: o.scopes ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  async function connect() {
    setBusy('connect');
    try {
      const res = await api.post<{ authorizationUrl?: string; authorized?: boolean }>(`/installations/${inst.id}/oauth/start`);
      if (res.authorizationUrl) {
        window.location.href = res.authorizationUrl;
        return;
      }
      toast.success('Conectado.');
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setBusy(null);
  }

  async function disconnect() {
    const ok = await confirmAction({ title: `Desconectar ${inst.name}?`, description: 'Os tokens OAuth são apagados. O agente perde acesso até você autorizar de novo.', destructive: true, confirmLabel: 'Desconectar' });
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

  async function saveClient() {
    setBusy('save');
    setErrors({});
    try {
      await api.patch(`/installations/${inst.id}`, {
        oauthClient: client.clientId.trim() ? { clientId: client.clientId.trim(), ...(client.clientSecret ? { clientSecret: client.clientSecret } : {}) } : null,
        oauthScopes: client.scopes.trim(),
      });
      toast.success('Client OAuth salvo. Autorize de novo.');
      setEditing(false);
      await reload();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    }
    setBusy(null);
  }

  return (
    <Panel>
      <PanelHead
        title="OAuth"
        description={
          o.connected
            ? `Conectado${o.expiresAt ? ` · token renova sozinho (expira ${formatDate(o.expiresAt)})` : ''}`
            : 'Autorize o Plugway a acessar sua conta neste provedor.'
        }
      >
        {o.connected ? (
          <Button variant="outline" onClick={disconnect} loading={busy === 'disconnect'}>
            <Link2Off /> Desconectar
          </Button>
        ) : null}
        <Button onClick={connect} loading={busy === 'connect'} variant={o.connected ? 'outline' : 'default'}>
          <Link2 /> {o.connected ? 'Reautorizar' : 'Autorizar'}
        </Button>
      </PanelHead>
      <div className="p-5">
        {editing ? (
          <div className="grid gap-4">
            <OAuthClientFields
              value={client}
              onChange={setClient}
              errors={errors}
              callbackUrl={o.callbackUrl}
              hasClientSecret={o.hasClientSecret}
              defaultScopes={o.defaultScopes}
              templateClient={o.templateClient}
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEditing(false)}>Cancelar</Button>
              <Button onClick={saveClient} loading={busy === 'save'}>Salvar client</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
            <span className="text-[var(--muted)]">
              Client:{' '}
              <span className="text-[var(--title)]">
                {o.clientId ? <code className="code-block">{o.clientId}</code> : o.templateClient ? 'app OAuth do Plugway' : 'registro dinâmico (DCR)'}
              </span>
              {o.scopes && <> · escopos <code className="code-block text-[var(--title)]">{o.scopes}</code></>}
            </span>
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>Usar meu app OAuth</Button>
          </div>
        )}
      </div>
    </Panel>
  );
}

function ConfigPanel({ inst, reload }: { inst: InstallationDetail; reload: () => Promise<void> }) {
  const schema = inst.template?.configSchema ?? [];
  const initialValues = useMemo(
    () => Object.fromEntries(Object.entries(inst.config.values).map(([k, v]) => [k, v ?? ''])) as Record<string, string>,
    [inst.config.values],
  );
  const [values, setValues] = useState(initialValues);
  const [headers, setHeaders] = useState<HeaderRow[]>(inst.config.headers.map((h) => ({ name: h.name, value: '', valueSet: h.valueSet })));
  const [name, setName] = useState(inst.name);
  const [slug, setSlug] = useState(inst.slug);
  const [url, setUrl] = useState(inst.url ?? '');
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
        ...(inst.template ? { values } : { url }),
        ...(inst.upstreamAuth === 'headers' ? { headers: headers.filter((h) => h.name.trim()).map(({ name, value }) => ({ name, value })) } : {}),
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
    <Panel>
      <PanelHead title="Configuração" description="Segredos ficam cifrados (AES-256-GCM) e nunca voltam para a tela." />
      <form onSubmit={save} className="grid gap-5 p-5" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="name" label="Nome" required error={errors.name}>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField id="slug" label="Slug" required hint="Mudar o slug quebra agentes que chamam pelo nome antigo." error={errors.slug}>
            <Input className="code-block" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} />
          </FormField>
        </div>
        {!inst.template && (
          <FormField id="url" label="URL" required error={errors.url}>
            <Input className="code-block" value={url} onChange={(e) => setUrl(e.target.value)} />
          </FormField>
        )}
        {inst.template && <ConfigFields schema={schema} values={values} onChange={setValues} errors={errors} secretKeysSet={inst.config.secretKeysSet} />}
        {inst.upstreamAuth === 'headers' && (
          <div className="grid gap-2">
            <p className="text-[13px] font-medium text-[var(--title)]">Headers</p>
            <HeaderFields rows={headers} onChange={setHeaders} />
          </div>
        )}
        <div className="flex justify-end">
          <Button type="submit" loading={saving}>Salvar</Button>
        </div>
      </form>
    </Panel>
  );
}

function RestEndpointsScopePanel({ inst, reload }: { inst: InstallationDetail; reload: () => Promise<void> }) {
  const endpoints = useApi<RestEndpointSummary[]>('/rest-endpoints');
  const initialIds = inst.endpointIds ?? [];
  const [restrict, setRestrict] = useState(initialIds.length > 0);
  const [selected, setSelected] = useState<string[]>(initialIds);
  const [saving, setSaving] = useState(false);

  async function saveScope() {
    setSaving(true);
    try {
      await api.patch(`/installations/${inst.id}`, { endpointIds: restrict ? selected : [] });
      toast.success('Escopo de endpoints REST salvo.');
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setSaving(false);
  }

  return (
    <Panel>
      <PanelHead
        title="Endpoints REST liberados"
        description="Esta tool do Plugway expõe seus endpoints REST por trás de list_mcp_tools e call_mcp_tool."
      >
        <Button variant="outline" size="sm" asChild>
          <Link href="/endpoints">
            <Webhook /> Todos os endpoints
          </Link>
        </Button>
        <Button size="sm" asChild>
          <Link href="/endpoints/new">
            <Plus /> Novo endpoint
          </Link>
        </Button>
      </PanelHead>
      <div className="grid gap-4 p-5">
        <label className="flex cursor-pointer items-center gap-2.5 text-[13px] font-medium text-[var(--title)]">
          <Checkbox checked={!restrict} onCheckedChange={(v) => setRestrict(!v)} />
          Liberar todos os endpoints REST ativos ({endpoints.data?.filter((e) => e.enabled).length ?? 0} ativos)
        </label>
        {restrict && (
          endpoints.data && endpoints.data.length > 0 ? (
            <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-[var(--radius-control)] border border-[var(--border)]">
              {endpoints.data.map((ep) => (
                <li key={ep.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-[var(--surface-muted)]">
                    <Checkbox
                      checked={selected.includes(ep.id)}
                      onCheckedChange={(v) => setSelected((prev) => (v ? [...prev, ep.id] : prev.filter((id) => id !== ep.id)))}
                    />
                    <HttpMethodBadge method={ep.method} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-[var(--title)]">{ep.name}</span>
                      <span className="code-block block truncate text-[11.5px] text-[var(--muted)]">{ep.slug} · {ep.url}</span>
                    </span>
                    {!ep.enabled && <Badge variant="neutral">Desativado</Badge>}
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12.5px] text-[var(--muted)]">Nenhum endpoint REST cadastrado ainda.</p>
          )
        )}
        <div className="flex justify-end">
          <Button type="button" size="sm" onClick={saveScope} loading={saving}>
            Salvar escopo de endpoints
          </Button>
        </div>
      </div>
    </Panel>
  );
}

export default function InstallationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const search = useSearchParams();
  const { data: inst, error, loading, reload } = useApi<InstallationDetail>(`/installations/${id}`);
  const logs = useApi<{ items: CallLog[] }>(`/logs?installationId=${id}&limit=8`);
  const [busy, setBusy] = useState<string | null>(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    if (search.get('oauth') === 'ok') {
      toast.success('Conta conectada com sucesso.');
      router.replace(`/installations/${id}`);
    }
  }, [search, router, id]);

  // Enquanto conecta, atualiza sozinho.
  useEffect(() => {
    if (inst?.status !== 'pending') return;
    const t = setTimeout(() => void reload(), 4000);
    return () => clearTimeout(t);
  }, [inst, reload]);

  async function run(kind: 'refresh' | 'upgrade') {
    setBusy(kind);
    try {
      await api.post(`/installations/${id}/${kind}`);
      toast.success(kind === 'refresh' ? 'Tools atualizadas.' : 'Atualizado para a nova versão.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
    await reload();
    setBusy(null);
  }

  async function remove() {
    const ok = await confirmAction({
      title: `Remover ${inst?.name}?`,
      description: 'O MCP sai de todas as credenciais. Agentes que chamam este slug passam a receber erro.',
      destructive: true,
      confirmLabel: 'Remover',
    });
    if (!ok) return;
    try {
      await api.del(`/installations/${id}`);
      toast.success('MCP removido.');
      router.push('/installations');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !inst) return <Skeleton className="h-96 w-full" />;

  const tools = inst.tools.filter((t) => !q || `${t.name} ${t.description ?? ''}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <>
      <PageHeader
        title={inst.name}
        back={{ label: 'Meus MCPs', href: '/installations' }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <InstallationStatusBadge status={inst.status} />
            <span className="code-block">{inst.slug}</span>·<span>{TRANSPORT_LABEL[inst.transport]}</span>·
            <span className="code-block truncate">{inst.transport === 'builtin' ? 'nativo · REST via MCP' : (inst.template?.packageRef ?? inst.url)}</span>
          </span>
        }
      >
        <Button variant="outline" onClick={() => run('refresh')} loading={busy === 'refresh'}>
          <RefreshCw /> Atualizar tools
        </Button>
        <Button variant="destructive-outline" onClick={remove}>
          <Trash2 /> Remover
        </Button>
      </PageHeader>

      <div className="grid gap-5">
        {inst.lastError && inst.status !== 'ok' && (
          <div role="alert" className="rounded-[var(--radius-card)] border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-3 text-[13px] text-[var(--danger)]">
            <p className="font-medium">{inst.status === 'needs_auth' ? 'Autorização necessária' : 'Não foi possível conectar'}</p>
            <p className="code-block mt-1 whitespace-pre-wrap break-words text-[12px]">{inst.lastError}</p>
          </div>
        )}
        {inst.status === 'pending' && (
          <div role="status" className="rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface-footer)] px-4 py-3 text-[13px] text-[var(--text)]">
            Iniciando o MCP e descobrindo as tools. Pacotes novos podem levar até um minuto na primeira vez.
          </div>
        )}
        {inst.newerVersion && (
          <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border border-[var(--info-border)] bg-[var(--info-soft)] px-4 py-3 text-[13px]">
            <ArrowUpCircle className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            <span className="flex-1">
              Nova versão aprovada: <code className="code-block">{inst.newerVersion.packageRef ?? inst.newerVersion.url}</code>
            </span>
            <Button size="sm" onClick={() => run('upgrade')} loading={busy === 'upgrade'}>Atualizar</Button>
          </div>
        )}

        {inst.oauth && <OAuthPanel inst={inst} reload={reload} />}

        {inst.transport === 'builtin' && <RestEndpointsScopePanel key={inst.updatedAt} inst={inst} reload={reload} />}

        <Panel>
          <PanelHead title={`Tools (${inst.tools.length})`} description={`Descobertas ${relativeTime(inst.toolsRefreshedAt)}. O agente as vê via list_mcp_tools({ mcp: "${inst.slug}" }).`}>
            {inst.tools.length > 6 && (
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]" aria-hidden="true" />
                <Input aria-label="Filtrar tools" placeholder="Filtrar" className="w-48 pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
            )}
          </PanelHead>
          {inst.tools.length ? (
            <div className="divide-y divide-[var(--border)]">
              {tools.map((t) => (
                <ToolRow key={t.name} tool={t} />
              ))}
            </div>
          ) : (
            <EmptyState icon={Wrench} title="Nenhuma tool ainda" description={inst.status === 'pending' ? 'Aguarde a primeira conexão.' : 'Corrija a configuração e clique em Atualizar tools.'} />
          )}
        </Panel>

        <ConfigPanel key={inst.updatedAt} inst={inst} reload={reload} />

        <Panel>
          <PanelHead title="Chamadas recentes">
            <Link href={`/logs?installationId=${inst.id}`} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[var(--accent)] hover:underline">
              Ver todas <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </Link>
          </PanelHead>
          {logs.data?.items.length ? (
            <ul className="divide-y divide-[var(--border)]">
              {logs.data.items.map((l) => (
                <li key={l.id} className="flex items-center gap-3 px-5 py-2.5 text-[12.5px]">
                  <span className="code-block min-w-0 flex-1 truncate text-[var(--title)]">{l.tool}</span>
                  <span className="hidden text-[var(--muted)] sm:inline">{l.grantName ?? '—'}</span>
                  <span className="tabular w-16 text-right text-[var(--muted)]">{l.durationMs} ms</span>
                  <span className="w-24 text-right text-[var(--placeholder)]">{relativeTime(l.createdAt)}</span>
                  <CallStatusBadge status={l.status} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-5 py-6 text-center text-[13px] text-[var(--muted)]">Sem chamadas ainda.</p>
          )}
        </Panel>

        <p className="flex items-center gap-2 text-[12px] text-[var(--placeholder)]">
          ID {inst.id} <CopyButton value={inst.id} label="Copiar ID" />
        </p>
      </div>
    </>
  );
}
