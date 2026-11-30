'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FolderPlus,
  KeyRound,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
  Webhook,
} from 'lucide-react';
import { toast } from 'react-toastify';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { RestServiceAuthDialog } from '@/components/rest-service-auth-dialog';
import { RestServiceDialog } from '@/components/rest-service-dialog';
import { HttpMethodBadge } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api, errorMessage } from '@/lib/api';
import { relativeTime, useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import type { HttpMethod, InstallationSummary, RestEndpointSummary, RestServiceSummary, Template } from '@/lib/types';

const METHODS: (HttpMethod | 'all')[] = ['all', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

const SOURCE_FORMAT_LABELS: Record<string, string> = {
  openapi3: 'OpenAPI 3',
  swagger2: 'Swagger 2',
  scribe: 'Knuckles Scribe',
  postman: 'Postman',
};

function EndpointTile({ ep }: { ep: RestEndpointSummary }) {
  return (
    <Link
      href={`/endpoints/${ep.id}`}
      className={cn(
        'flex h-full flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-white p-4 transition-colors hover:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]',
        !ep.enabled && 'opacity-70',
      )}
    >
      <div className="flex items-start gap-2.5">
        <HttpMethodBadge method={ep.method} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-medium text-[var(--title)]">{ep.name}</span>
          <span className="code-block block truncate text-[11.5px] text-[var(--muted)]">{ep.slug}</span>
        </span>
        {!ep.enabled && <Badge variant="neutral">Rascunho</Badge>}
      </div>
      <p className="code-block line-clamp-2 min-h-10 break-all text-[12px] leading-5 text-[var(--muted)]">{ep.url}</p>
      {ep.description && <p className="line-clamp-2 text-[12.5px] leading-5 text-[var(--text)]">{ep.description}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1 text-[11.5px] text-[var(--muted)]">
        {ep.urlParamsCount > 0 && (
          <Badge variant="outline">
            {ep.urlParamsCount} param{ep.urlParamsCount > 1 ? 's' : ''}
          </Badge>
        )}
        {ep.headerCount > 0 && (
          <Badge variant="outline">
            {ep.headerCount} header{ep.headerCount > 1 ? 's' : ''}
          </Badge>
        )}
        {ep.hasInputSchema && <Badge variant="outline">input</Badge>}
        {ep.hasOutputSchema && <Badge variant="outline">output</Badge>}
        <span className="ml-auto text-[11.5px] text-[var(--placeholder)]">{relativeTime(ep.updatedAt)}</span>
      </div>
    </Link>
  );
}

export default function EndpointsPage() {
  const endpointsApi = useApi<RestEndpointSummary[]>('/rest-endpoints');
  const servicesApi = useApi<RestServiceSummary[]>('/rest-services');
  const installs = useApi<InstallationSummary[]>('/installations');
  const catalog = useApi<Template[]>('/catalog');

  const [q, setQ] = useState('');
  const [method, setMethod] = useState<HttpMethod | 'all'>('all');
  const [serviceFilter, setServiceFilter] = useState<string>('all');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const [serviceDialogOpen, setServiceDialogOpen] = useState(false);
  const [editingService, setEditingService] = useState<RestServiceSummary | null>(null);
  const [authServiceId, setAuthServiceId] = useState<string | null>(null);
  const [deletingService, setDeletingService] = useState<RestServiceSummary | null>(null);
  const [deleteWithEndpoints, setDeleteWithEndpoints] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const result = params.get('serviceAuth');
    if (!result) return;
    if (result === 'ok') {
      toast.success('Conta OAuth do serviço conectada com sucesso!');
      const sid = params.get('serviceId');
      if (sid) setAuthServiceId(sid);
    } else if (result === 'error') {
      const reason = params.get('reason') || 'Erro na autenticação OAuth.';
      toast.error(`Falha ao conectar OAuth do serviço: ${reason}`);
    }
    params.delete('serviceAuth');
    params.delete('serviceId');
    params.delete('reason');
    const nextSearch = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`);
  }, []);

  const endpoints = endpointsApi.data ?? [];
  const services = servicesApi.data ?? [];
  const loading = endpointsApi.loading || servicesApi.loading;
  const error = endpointsApi.error ?? servicesApi.error;

  const restInstall = useMemo(
    () => installs.data?.find((i) => i.transport === 'builtin' || i.template?.slug === 'plugway-rest') ?? null,
    [installs.data],
  );
  const restTemplate = useMemo(
    () => catalog.data?.find((t) => t.transport === 'builtin' || t.slug === 'plugway-rest') ?? null,
    [catalog.data],
  );

  const counts = useMemo(() => {
    const c: Partial<Record<HttpMethod, number>> = {};
    for (const ep of endpoints) c[ep.method] = (c[ep.method] ?? 0) + 1;
    return c;
  }, [endpoints]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return endpoints.filter((ep) => {
      if (method !== 'all' && ep.method !== method) return false;
      if (serviceFilter === '__unassigned__' && ep.serviceId) return false;
      if (serviceFilter !== 'all' && serviceFilter !== '__unassigned__' && ep.serviceId !== serviceFilter) return false;
      if (!term) return true;
      return `${ep.name} ${ep.slug} ${ep.url} ${ep.description} ${ep.service?.name ?? ''} ${ep.service?.slug ?? ''}`
        .toLowerCase()
        .includes(term);
    });
  }, [endpoints, q, method, serviceFilter]);

  const grouped = useMemo(() => {
    const byService = new Map<string, RestEndpointSummary[]>();
    const unassigned: RestEndpointSummary[] = [];
    for (const ep of filtered) {
      if (ep.serviceId) {
        const list = byService.get(ep.serviceId) ?? [];
        list.push(ep);
        byService.set(ep.serviceId, list);
      } else {
        unassigned.push(ep);
      }
    }

    const hasActiveFilter = Boolean(q.trim()) || method !== 'all';
    const serviceSections = services
      .filter((svc) => {
        if (serviceFilter === '__unassigned__') return false;
        if (serviceFilter !== 'all' && serviceFilter !== svc.id) return false;
        const items = byService.get(svc.id) ?? [];
        if (hasActiveFilter && items.length === 0) {
          const term = q.trim().toLowerCase();
          return Boolean(term && method === 'all' && `${svc.name} ${svc.slug} ${svc.baseUrl ?? ''}`.toLowerCase().includes(term));
        }
        return true;
      })
      .map((svc) => ({
        service: svc,
        items: byService.get(svc.id) ?? [],
      }));

    return { serviceSections, unassigned };
  }, [filtered, services, q, method, serviceFilter]);

  const hasAnyContent = endpoints.length > 0 || services.length > 0;
  const unassignedTotal = useMemo(() => endpoints.filter((e) => !e.serviceId).length, [endpoints]);

  function reloadAll() {
    endpointsApi.reload();
    servicesApi.reload();
  }

  function openCreateService() {
    setEditingService(null);
    setServiceDialogOpen(true);
  }

  function openEditService(svc: RestServiceSummary) {
    setEditingService(svc);
    setServiceDialogOpen(true);
  }

  async function confirmDeleteService() {
    if (!deletingService) return;
    setDeleting(true);
    try {
      await api.del(`/rest-services/${deletingService.id}${deleteWithEndpoints ? '?deleteEndpoints=true' : ''}`);
      toast.success(
        deleteWithEndpoints
          ? `Serviço "${deletingService.name}" e seus endpoints excluídos.`
          : `Serviço "${deletingService.name}" excluído. Os endpoints foram mantidos como avulsos.`,
      );
      if (serviceFilter === deletingService.id) setServiceFilter('all');
      setDeletingService(null);
      setDeleteWithEndpoints(false);
      reloadAll();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setDeleting(false);
  }

  return (
    <>
      <PageHeader
        title="Endpoints REST"
        description="Organize APIs REST por serviço (app), importe automaticamente via link (OpenAPI, Swagger, Knuckles Scribe, Postman) e exponha aos agentes via MCP."
        action={{ label: 'Novo endpoint', href: '/endpoints/new' }}
      >
        <Button variant="outline" onClick={openCreateService}>
          <FolderPlus /> Novo serviço
        </Button>
        <Button variant="outline" asChild>
          <Link href="/endpoints/import">
            <Download /> Importar API
          </Link>
        </Button>
      </PageHeader>

      {installs.data &&
        (restInstall ? (
          <div className="mb-5 flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-white px-4 py-3 text-[13px]">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--positive)]" aria-hidden="true" />
            <span className="min-w-0 flex-1 text-[var(--text)]">
              MCP <code className="code-block font-medium text-[var(--title)]">{restInstall.slug}</code> instalado — lembre-se de liberá-lo nas suas{' '}
              <Link href="/credentials" className="font-medium text-[var(--accent)] hover:underline">
                Credenciais
              </Link>{' '}
              para os agentes executarem estes endpoints.
            </span>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/installations/${restInstall.id}`}>
                Abrir MCP <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        ) : (
          <div className="mb-5 flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-4 py-3 text-[13px]">
            <Webhook className="h-4 w-4 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
            <span className="min-w-0 flex-1 text-[var(--title)]">
              Instale a tool oficial <strong>Plugway REST</strong> do catálogo para expor seus endpoints aos agentes por trás de{' '}
              <code className="code-block">list_mcp_tools</code> e <code className="code-block">call_mcp_tool</code>.
            </span>
            <Button size="sm" asChild>
              <Link href={restTemplate ? `/installations/new?template=${restTemplate.id}` : '/catalog'}>Instalar Plugway REST</Link>
            </Button>
          </div>
        ))}

      {error && <ErrorState message={error} onRetry={reloadAll} />}
      {loading && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, k) => (
            <Skeleton key={k} className="h-40" />
          ))}
        </div>
      )}
      {!loading && !error && !hasAnyContent && (
        <EmptyState
          icon={Webhook}
          title="Nenhum endpoint REST ainda"
          description="Importe uma API inteira colando o link do Swagger, Knuckles Scribe ou OpenAPI, ou cadastre seu primeiro endpoint manualmente."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button asChild>
                <Link href="/endpoints/import">
                  <Download /> Importar API por link ou arquivo
                </Link>
              </Button>
              <Button variant="outline" asChild>
                <Link href="/endpoints/new">Criar endpoint manualmente</Link>
              </Button>
            </div>
          }
        />
      )}

      {!loading && !error && hasAnyContent && (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Buscar endpoint ou serviço"
                placeholder="Buscar por serviço, nome, slug ou URL"
                className="pl-8"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>

            {services.length > 0 && (
              <select
                aria-label="Filtrar por serviço"
                value={serviceFilter}
                onChange={(e) => setServiceFilter(e.target.value)}
                className="h-9 rounded-[var(--radius-control)] border border-[var(--border)] bg-white px-2.5 text-[12.5px] font-medium text-[var(--title)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]"
              >
                <option value="all">Todos os serviços ({services.length})</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.endpointCount})
                  </option>
                ))}
                {unassignedTotal > 0 && <option value="__unassigned__">Sem serviço ({unassignedTotal})</option>}
              </select>
            )}

            <div role="radiogroup" aria-label="Filtrar por método" className="flex flex-wrap gap-1.5">
              {METHODS.filter((m) => m === 'all' || counts[m]).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={method === m}
                  onClick={() => setMethod(m)}
                  className={cn(
                    'h-8 cursor-pointer rounded-full border px-3 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]',
                    method === m
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                      : 'border-[var(--border)] bg-white text-[var(--text)] hover:bg-[var(--surface-muted)]',
                  )}
                >
                  {m === 'all' ? 'Todos' : m}{' '}
                  <span className="tabular text-[var(--muted)]">{m === 'all' ? endpoints.length : counts[m]}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-6">
            {grouped.serviceSections.map(({ service, items }) => {
              const isCollapsed = Boolean(collapsed[service.id]);
              return (
                <section
                  key={service.id}
                  className="overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface-footer)]/50"
                >
                  <div className="flex flex-wrap items-center gap-3 border-b border-[var(--border)] bg-white px-4 py-3.5">
                    <button
                      type="button"
                      onClick={() => setCollapsed((prev) => ({ ...prev, [service.id]: !prev[service.id] }))}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
                      aria-expanded={!isCollapsed}
                    >
                      {isCollapsed ? (
                        <ChevronRight className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                      )}
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[var(--radius-control)] bg-[var(--accent-soft)] text-[var(--accent-strong)]">
                        <Layers className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-[14.5px] font-semibold text-[var(--title)]">{service.name}</span>
                          <span className="code-block text-[11.5px] text-[var(--muted)]">{service.slug}</span>
                          {service.sourceFormat && (
                            <Badge variant="outline">{SOURCE_FORMAT_LABELS[service.sourceFormat] ?? service.sourceFormat}</Badge>
                          )}
                          <Badge variant="neutral">
                            {items.length} endpoint{items.length === 1 ? '' : 's'}
                          </Badge>
                          {service.auth && service.auth.type !== 'none' && (
                            <Badge
                              variant={
                                service.auth.status === 'active'
                                  ? 'positive'
                                  : service.auth.status === 'error'
                                    ? 'destructive'
                                    : service.auth.status === 'needs_auth' || service.auth.status === 'expired'
                                      ? 'warning'
                                      : 'outline'
                              }
                            >
                              {service.auth.type === 'custom_token'
                                ? service.auth.status === 'active'
                                  ? 'Token ativo'
                                  : service.auth.status === 'error'
                                    ? 'Erro no token'
                                    : 'Token customizado'
                                : service.auth.status === 'active'
                                  ? 'OAuth ativo'
                                  : service.auth.status === 'needs_auth'
                                    ? 'Conectar OAuth'
                                    : service.auth.status === 'expired'
                                      ? 'OAuth expirado'
                                      : service.auth.status === 'error'
                                        ? 'Erro OAuth'
                                        : 'OAuth configurado'}
                            </Badge>
                          )}
                        </span>
                        {(service.baseUrl || service.description) && (
                          <span className="mt-0.5 block truncate text-[12px] text-[var(--muted)]">
                            {service.baseUrl ? <span className="code-block">{service.baseUrl}</span> : service.description}
                          </span>
                        )}
                      </span>
                    </button>

                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant={service.auth && service.auth.type !== 'none' ? 'outline' : 'ghost'}
                        size="sm"
                        onClick={() => setAuthServiceId(service.id)}
                      >
                        <KeyRound /> Autenticação
                      </Button>
                      <Button variant="outline" size="sm" asChild>
                        <Link href={`/endpoints/new?serviceId=${service.id}`}>
                          <Plus /> Endpoint
                        </Link>
                      </Button>
                      <IconButton type="button" aria-label={`Editar serviço ${service.name}`} onClick={() => openEditService(service)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </IconButton>
                      <IconButton
                        type="button"
                        aria-label={`Excluir serviço ${service.name}`}
                        onClick={() => {
                          setDeletingService(service);
                          setDeleteWithEndpoints(false);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </IconButton>
                    </div>
                  </div>

                  {!isCollapsed && (
                    <div className="p-4">
                      {items.length ? (
                        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          {items.map((ep) => (
                            <li key={ep.id}>
                              <EndpointTile ep={ep} />
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-dashed border-[var(--border)] bg-white px-4 py-4 text-[12.5px] text-[var(--muted)]">
                          <span>Nenhum endpoint neste serviço ainda.</span>
                          <Button variant="outline" size="sm" asChild>
                            <Link href={`/endpoints/new?serviceId=${service.id}`}>
                              <Plus /> Adicionar endpoint
                            </Link>
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              );
            })}

            {grouped.unassigned.length > 0 && (
              <section className={cn(services.length > 0 && 'rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface-footer)]/50 overflow-hidden')}>
                {services.length > 0 && (
                  <div className="flex items-center gap-2.5 border-b border-[var(--border)] bg-white px-4 py-3">
                    <Webhook className="h-4 w-4 text-[var(--muted)]" aria-hidden="true" />
                    <h2 className="text-[14px] font-semibold text-[var(--title)]">Sem serviço (Avulsos)</h2>
                    <Badge variant="neutral">
                      {grouped.unassigned.length} endpoint{grouped.unassigned.length === 1 ? '' : 's'}
                    </Badge>
                  </div>
                )}
                <div className={cn(services.length > 0 && 'p-4')}>
                  <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {grouped.unassigned.map((ep) => (
                      <li key={ep.id}>
                        <EndpointTile ep={ep} />
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            )}

            {!grouped.serviceSections.length && !grouped.unassigned.length && (
              <p className="py-10 text-center text-[13px] text-[var(--muted)]">Nenhum endpoint ou serviço com esse filtro.</p>
            )}
          </div>
        </>
      )}

      <RestServiceDialog
        open={serviceDialogOpen}
        onOpenChange={setServiceDialogOpen}
        initial={editingService}
        onSaved={() => reloadAll()}
      />

      <RestServiceAuthDialog
        open={Boolean(authServiceId)}
        onOpenChange={(open) => !open && setAuthServiceId(null)}
        service={services.find((s) => s.id === authServiceId) ?? null}
        endpoints={endpoints}
        onSaved={() => reloadAll()}
      />

      <Dialog open={Boolean(deletingService)} onOpenChange={(open) => !open && setDeletingService(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Excluir serviço “{deletingService?.name}”?</DialogTitle>
            <DialogDescription>
              Escolha se deseja apenas remover o agrupamento (mantendo os endpoints como avulsos) ou excluir todos os endpoints deste serviço.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-3">
            {deletingService && deletingService.endpointCount > 0 && (
              <label className="flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)] p-3 text-[13px] text-[var(--title)]">
                <Checkbox checked={deleteWithEndpoints} onCheckedChange={(v) => setDeleteWithEndpoints(Boolean(v))} className="mt-0.5" />
                <span>
                  Excluir também os <strong>{deletingService.endpointCount}</strong> endpoint{deletingService.endpointCount === 1 ? '' : 's'} vinculados a este serviço (irreversível).
                </span>
              </label>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingService(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" loading={deleting} onClick={confirmDeleteService}>
              Excluir serviço
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
