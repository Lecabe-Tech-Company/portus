'use client';

import Link from 'next/link';
import { use, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowUpCircle,
  ExternalLink,
  Link2,
  Link2Off,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Webhook,
  Wrench,
} from 'lucide-react';
import { toast } from 'react-toastify';
import { ConfigFields, HeaderFields, type HeaderRow } from '@/components/config-fields';
import { ConnectorLogo, ConnectorLogoField } from '@/components/connector-logo';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { OAuthClientFields, type OAuthClientValue } from '@/components/oauth-client-fields';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { formatDate, relativeTime, useApi } from '@/lib/hooks';
import type { CallLog, InstallationDetail, RestEndpointSummary, Tool } from '@/lib/types';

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

function OAuthSection({ inst, reload }: { inst: InstallationDetail; reload: () => Promise<void> }) {
  const o = inst.oauth!;
  const [client, setClient] = useState<OAuthClientValue>({
    clientId: o.clientId ?? '',
    clientSecret: '',
    scopes: o.scopes ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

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

  async function saveClient() {
    setBusy('save');
    setErrors({});
    try {
      await api.patch(`/installations/${inst.id}`, {
        oauthClient: client.clientId.trim()
          ? { clientId: client.clientId.trim(), ...(client.clientSecret ? { clientSecret: client.clientSecret } : {}) }
          : null,
        oauthScopes: client.scopes.trim(),
      });
      toast.success('App OAuth salvo. Autorize novamente.');
      setEditing(false);
      await reload();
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
          <h2 className="text-[14.5px] font-semibold text-[var(--title)]">Autenticação OAuth</h2>
          <p className="text-[12.5px] text-[var(--muted)]">
            {o.connected
              ? `Conectado${o.expiresAt ? ` · renova automaticamente (expira ${formatDate(o.expiresAt)})` : ''}`
              : 'Autorize o Plugway a acessar sua conta neste provedor.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {o.connected && (
            <Button variant="outline" size="sm" onClick={disconnect} loading={busy === 'disconnect'}>
              <Link2Off /> Desconectar
            </Button>
          )}
          <Button size="sm" onClick={connect} loading={busy === 'connect'} variant={o.connected ? 'outline' : 'default'}>
            <Link2 /> {o.connected ? 'Reautorizar' : 'Autorizar'}
          </Button>
        </div>
      </div>

      {editing ? (
        <div className="grid max-w-2xl gap-4 pt-2">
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
            <Button variant="outline" size="sm" onClick={() => setEditing(false)}>
              Cancelar
            </Button>
            <Button size="sm" onClick={saveClient} loading={busy === 'save'}>
              Salvar client
            </Button>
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
          <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
            Usar meu app OAuth
          </Button>
        </div>
      )}
    </section>
  );
}

function ConfigSection({ inst, reload }: { inst: InstallationDetail; reload: () => Promise<void> }) {
  const schema = inst.template?.configSchema ?? [];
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
        ...(inst.template ? { values } : { url }),
        ...(inst.upstreamAuth === 'headers'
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
        <h2 className="text-[14.5px] font-semibold text-[var(--title)]">Configuração geral</h2>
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
      {inst.template && (
        <ConfigFields
          schema={schema}
          values={values}
          onChange={setValues}
          errors={errors}
          secretKeysSet={inst.config.secretKeysSet}
        />
      )}
      {inst.upstreamAuth === 'headers' && (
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
          <h2 className="text-[14.5px] font-semibold text-[var(--title)]">Endpoints expostos por este conector</h2>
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

  async function remove() {
    const ok = await confirmAction({
      title: `Remover ${inst?.name}?`,
      description: 'Este conector sai de todas as credenciais. Agentes que chamam este slug passam a receber erro.',
      destructive: true,
      confirmLabel: 'Remover',
    });
    if (!ok) return;
    try {
      await api.del(`/installations/${id}`);
      toast.success('Conector removido.');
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
        title={
          <span className="inline-flex items-center gap-3">
            <ConnectorLogo
              logoUrl={inst.logoUrl ?? inst.template?.logoUrl}
              name={inst.name}
              transport={inst.transport}
              size="md"
            />
            <span className="truncate">{inst.name}</span>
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
        <Button variant="destructive-outline" onClick={remove}>
          <Trash2 /> Remover
        </Button>
      </PageHeader>

      <div className="mb-5 grid gap-3">
        {inst.lastError && inst.status !== 'ok' && (
          <div
            role="alert"
            className="rounded-[var(--radius-control)] border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-3 text-[13px] text-[var(--danger)]"
          >
            <p className="font-medium">{inst.status === 'needs_auth' ? 'Autorização necessária' : 'Não foi possível conectar'}</p>
            <p className="code-block mt-1 whitespace-pre-wrap break-words text-[12px]">{inst.lastError}</p>
          </div>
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
              Nova versão aprovada:{' '}
              <code className="code-block">{inst.newerVersion.packageRef ?? inst.newerVersion.url}</code>
            </span>
            <Button size="sm" onClick={() => run('upgrade')} loading={busy === 'upgrade'}>
              Atualizar
            </Button>
          </div>
        )}
      </div>

      <Tabs defaultValue={inst.status === 'needs_auth' ? 'config' : 'tools'}>
        <TabsList className="mb-5">
          <TabsTrigger value="tools">Ferramentas ({inst.tools.length})</TabsTrigger>
          <TabsTrigger value="config">Configuração & Auth</TabsTrigger>
          <TabsTrigger value="calls">Chamadas recentes ({logs.data?.items.length ?? 0})</TabsTrigger>
        </TabsList>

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

        <TabsContent value="config" className="space-y-6">
          {inst.oauth && <OAuthSection inst={inst} reload={reload} />}
          {inst.transport === 'builtin' && <RestEndpointsScopeSection key={inst.updatedAt} inst={inst} reload={reload} />}
          <ConfigSection key={inst.updatedAt} inst={inst} reload={reload} />
          <div className="flex items-center gap-2 border-t border-[var(--border)] pt-4 text-[12px] text-[var(--muted)]">
            <span>ID do conector:</span>
            <CodeCopyField value={inst.id} ariaLabel="Copiar ID do conector" />
          </div>
        </TabsContent>

        <TabsContent value="calls">
          <div className="mb-3 flex items-center justify-between">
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
    </>
  );
}
