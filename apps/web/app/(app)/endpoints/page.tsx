'use client';

import Link from 'next/link';
import styles from './endpoint-list.module.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderPlus,
  KeyRound,
  Layers,
  Pencil,
  Plus,
  Power,
  Search,
  Trash2,
  Webhook,
} from 'lucide-react';
import { toast } from 'react-toastify';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { RestServiceDialog } from '@/components/rest-service-dialog';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DataTableSection, usePagination } from '@/components/ui/data-table';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SkeletonRows } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, errorMessage, oauthReason } from '@/lib/api';
import { useApi, useFitCount } from '@/lib/hooks';
import { endpointCategory } from '@/lib/categorize';
import { HttpMethodBadge } from '@/components/status';
import { cn } from '@/lib/utils';
import type { InstallationSummary, RestEndpointSummary, RestServiceSummary, Template } from '@/lib/types';

const SOURCE_FORMAT_LABELS: Record<string, string> = {
  openapi3: 'OpenAPI 3',
  swagger2: 'Swagger 2',
  scribe: 'Scribe',
  postman: 'Postman',
  docs: 'Docs',
  manual: 'Manual',
};

function authBadge(svc: RestServiceSummary) {
  const auth = svc.auth;
  if (!auth || auth.type === 'none') {
    return <Badge variant="neutral">Sem auth</Badge>;
  }
  if (auth.type === 'bearer_token' && auth.status === 'active') {
    return <Badge variant="positive">Bearer Token</Badge>;
  }
  if (auth.status === 'active') {
    return <Badge variant="positive">OAuth / Token ativo</Badge>;
  }
  if (auth.status === 'expired') {
    return <Badge variant="warning">Token expirado</Badge>;
  }
  if (auth.status === 'needs_auth') {
    return <Badge variant="golden">Autorizar OAuth</Badge>;
  }
  if (auth.status === 'error') {
    return <Badge variant="destructive">Erro na auth</Badge>;
  }
  return <Badge variant="info">Configurada</Badge>;
}

function pathOf(url: string) {
  try {
    return new URL(url.replace(/\{/g, '%7B').replace(/\}/g, '%7D')).pathname.replace(/%7B/g, '{').replace(/%7D/g, '}');
  } catch {
    return url;
  }
}

export default function ApisPage() {
  const servicesApi = useApi<RestServiceSummary[]>('/rest-services');
  const endpointsApi = useApi<RestEndpointSummary[]>('/rest-endpoints');
  const installs = useApi<InstallationSummary[]>('/installations');
  const catalog = useApi<Template[]>('/catalog');

  const [q, setQ] = useState('');
  const [serviceDialogOpen, setServiceDialogOpen] = useState(false);
  const [editingService, setEditingService] = useState<RestServiceSummary | null>(null);
  const [deletingService, setDeletingService] = useState<RestServiceSummary | null>(null);
  const [deleteWithEndpoints, setDeleteWithEndpoints] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const result = params.get('serviceAuth');
    if (!result) return;
    if (result === 'ok') {
      toast.success('Conta OAuth da API conectada com sucesso!');
    } else if (result === 'error') {
      const reason = oauthReason(params.get('reason'));
      toast.error(`Falha ao conectar OAuth da API: ${reason}`, { autoClose: 12000 });
    }
    params.delete('serviceAuth');
    params.delete('serviceId');
    params.delete('reason');
    const nextSearch = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`);
  }, []);

  const services = servicesApi.data ?? [];
  const endpoints = endpointsApi.data ?? [];
  const loading = servicesApi.loading || endpointsApi.loading;
  const error = servicesApi.error ?? endpointsApi.error;

  const restInstall = useMemo(
    () => installs.data?.find((i) => i.transport === 'builtin' || i.template?.slug === 'plugway-rest') ?? null,
    [installs.data],
  );
  const restTemplate = useMemo(
    () => catalog.data?.find((t) => t.transport === 'builtin' || t.slug === 'plugway-rest') ?? null,
    [catalog.data],
  );

  const unassignedCount = useMemo(() => endpoints.filter((e) => !e.serviceId).length, [endpoints]);
  const unassignedActive = useMemo(() => endpoints.filter((e) => !e.serviceId && e.enabled).length, [endpoints]);

  const filteredServices = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return services;
    return services.filter((s) =>
      `${s.name} ${s.slug} ${s.baseUrl ?? ''} ${s.description}`.toLowerCase().includes(term),
    );
  }, [services, q]);

  const servicesPager = usePagination(filteredServices, {
    resetKey: q,
    itemLabel: 'APIs',
  });

  async function confirmDeleteService() {
    if (!deletingService) return;
    setDeleting(true);
    try {
      await api.del(
        `/rest-services/${deletingService.id}${deleteWithEndpoints || deletingService.definitionId ? '?deleteEndpoints=true' : ''}`,
      );
      toast.success(
        deleteWithEndpoints || deletingService.definitionId
          ? `API "${deletingService.name}" e seus endpoints removidos.`
          : `API "${deletingService.name}" removida (endpoints mantidos sem API).`,
      );
      setDeletingService(null);
      setDeleteWithEndpoints(false);
      await Promise.all([servicesApi.reload(), endpointsApi.reload()]);
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setDeleting(false);
  }

  // UX-01: workbench — APIs à esquerda, endpoints por categoria à direita, sem scroll de página.
  const initialApi = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('api') : null;
  const [apiFilter, setApiFilter] = useState<string>(initialApi ?? 'all');
  const [category, setCategory] = useState<string>('all');
  const [method, setMethod] = useState<string>('all');
  const [draftsOnly, setDraftsOnly] = useState(false);
  const [page, setPage] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [togglingIds, setTogglingIds] = useState<Set<string>>(new Set());
  const [bulkLoading, setBulkLoading] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const perPage = useFitCount(listRef, 48, { reserve: 80 }) ?? 10;

  const scoped = useMemo(
    () => endpoints.filter((e) => apiFilter === 'all' || (apiFilter === 'none' ? !e.serviceId : e.serviceId === apiFilter)),
    [endpoints, apiFilter],
  );
  const categories = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of scoped) m.set(endpointCategory(e.url), (m.get(endpointCategory(e.url)) ?? 0) + 1);
    return [...m].sort((x, y) => y[1] - x[1]);
  }, [scoped]);
  const methods = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of scoped) m.set(e.method, (m.get(e.method) ?? 0) + 1);
    return [...m];
  }, [scoped]);
  const listed = useMemo(() => {
    const term = q.trim().toLowerCase();
    return scoped.filter((e) =>
      (category === 'all' || endpointCategory(e.url) === category) &&
      (method === 'all' || e.method === method) &&
      (!draftsOnly || !e.enabled) &&
      (!term || `${e.name} ${e.slug} ${e.url} ${e.description}`.toLowerCase().includes(term)));
  }, [scoped, category, method, draftsOnly, q]);
  useEffect(() => setPage(0), [apiFilter, category, method, draftsOnly, q, perPage]);
  useEffect(() => {
    setCategory('all');
    setSelectedIds(new Set());
  }, [apiFilter]);
  useEffect(() => {
    const valid = new Set(endpoints.map((e) => e.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [endpoints]);

  const pages = Math.max(1, Math.ceil(listed.length / perPage));
  const current = Math.min(page, pages - 1);
  const visible = listed.slice(current * perPage, (current + 1) * perPage);
  const activeService = services.find((s) => s.id === apiFilter) ?? null;
  const drafts = scoped.filter((e) => !e.enabled).length;
  const listedDraftIds = useMemo(() => listed.filter((e) => !e.enabled).map((e) => e.id), [listed]);
  const allVisibleSelected = visible.length > 0 && visible.every((e) => selectedIds.has(e.id));
  const someVisibleSelected = visible.some((e) => selectedIds.has(e.id));
  const selectedInListedCount = useMemo(() => listed.filter((e) => selectedIds.has(e.id)).length, [listed, selectedIds]);

  function toggleSelectOne(id: string, checked: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleSelectVisible() {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const e of visible) next.delete(e.id);
      } else {
        for (const e of visible) next.add(e.id);
      }
      return next;
    });
  }

  function selectAllListed() {
    setSelectedIds(new Set(listed.map((e) => e.id)));
  }

  async function toggleEndpointEnabled(ep: RestEndpointSummary) {
    const nextEnabled = !ep.enabled;
    setTogglingIds((prev) => new Set(prev).add(ep.id));
    try {
      await api.patch(`/rest-endpoints/${ep.id}`, { enabled: nextEnabled });
      toast.success(nextEnabled ? `"${ep.name}" ativado.` : `"${ep.name}" desativado.`);
      await Promise.all([endpointsApi.reload(), servicesApi.reload()]);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setTogglingIds((prev) => {
        const next = new Set(prev);
        next.delete(ep.id);
        return next;
      });
    }
  }

  async function runBulkEnabled(ids: string[], enabled: boolean) {
    if (ids.length === 0) return;
    setBulkLoading(true);
    try {
      const res = await api.post<{ count: number; enabled: boolean }>('/rest-endpoints/bulk-enabled', { ids, enabled });
      const count = res.count ?? ids.length;
      toast.success(
        enabled
          ? `${count} ${count === 1 ? 'endpoint ativado' : 'endpoints ativados'}.`
          : `${count} ${count === 1 ? 'endpoint desativado' : 'endpoints desativados'}.`,
      );
      setSelectedIds(new Set());
      await Promise.all([endpointsApi.reload(), servicesApi.reload()]);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBulkLoading(false);
    }
  }

  const chip = (on: boolean) => cn('shrink-0 rounded-full border px-2.5 py-0.5 text-[12px] font-medium', on ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--accent)]');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="APIs" description="Gerencie as instâncias e os endpoints REST que seus agentes podem chamar.">
        <Button variant="outline" asChild><Link href="/endpoints/definitions"><Layers /> Configurações</Link></Button>
        <Button asChild><Link href="/endpoints/import"><Download /> Importar API</Link></Button>
        <Button variant="outline" asChild><Link href="/catalog/apis"><BookOpen /> Catálogo</Link></Button>
        <Button variant="outline" onClick={() => { setEditingService(null); setServiceDialogOpen(true); }}><FolderPlus /> Nova API</Button>
        <Button variant="ghost" asChild><Link href="/endpoints/new"><Plus /> Novo endpoint</Link></Button>
      </PageHeader>

      {!restInstall && restTemplate && !loading && (
        <div className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-warm)]/60 px-3 py-2 text-[13px]">
          <span className="text-[var(--title)]">Para os agentes chamarem estes endpoints, ative o conector nativo <strong>Plugway REST</strong>.</span>
          <Button size="sm" variant="outline" asChild><Link href={`/installations/new?template=${restTemplate.id}`}>Ativar conector <ArrowRight className="size-3.5" /></Link></Button>
        </div>
      )}

      {error && <ErrorState message={error} onRetry={() => { void servicesApi.reload(); void endpointsApi.reload(); }} />}
      {loading && <SkeletonRows count={10} rowHeight={48} />}

      {!loading && !error && services.length === 0 && endpoints.length === 0 && (
        <EmptyState icon={Webhook} title="Nenhuma API cadastrada" description="Escolha uma API do catálogo ou importe uma especificação própria."
          action={<Button asChild><Link href="/catalog/apis"><BookOpen /> Explorar catálogo</Link></Button>} />
      )}

      {!loading && !error && (services.length > 0 || endpoints.length > 0) && (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(220px,260px)_minmax(0,1fr)]">
          {/* APIs */}
          <label className="lg:hidden">
            <span className="sr-only">API</span>
            <select className="h-10 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px]" value={apiFilter} onChange={(e) => setApiFilter(e.target.value)}>
              <option value="all">Todas as APIs ({endpoints.length})</option>
              {services.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.endpointCount})</option>)}
              {unassignedCount > 0 && <option value="none">Avulsos ({unassignedCount})</option>}
            </select>
          </label>
          <nav aria-label="APIs" className="relative hidden min-h-0 overflow-y-auto rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] p-1 lg:block">
            {[{ id: 'all', name: 'Todas as APIs', count: endpoints.length, svc: null as RestServiceSummary | null },
              ...filteredServices.map((s) => ({ id: s.id, name: s.name, count: s.endpointCount, svc: s })),
              ...(unassignedCount ? [{ id: 'none', name: 'Avulsos', count: unassignedCount, svc: null }] : [])].map((row) => (
              <button key={row.id} type="button" onClick={() => setApiFilter(row.id)} aria-current={apiFilter === row.id ? 'true' : undefined}
                className={cn('flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-[13px]', apiFilter === row.id ? 'bg-[var(--surface-warm)] font-semibold text-[var(--title)]' : 'text-[var(--text)] hover:bg-[var(--surface-muted)]')}>
                <span className="min-w-0">
                  <span className="block truncate">{row.name}</span>
                  {row.svc && (
                    <span className="block truncate text-[11.5px] font-normal text-[var(--muted)]">
                      {row.svc.auth && row.svc.auth.type !== 'none'
                        ? row.svc.auth.type === 'bearer_token'
                          ? 'Bearer Token'
                          : row.svc.auth.status === 'active'
                            ? 'Autenticação ativa'
                            : 'Autenticação pendente'
                        : 'Sem autenticação'}
                    </span>
                  )}
                </span>
                <span className="shrink-0 tabular-nums text-[11.5px] text-[var(--muted)]">{row.count}</span>
              </button>
            ))}
          </nav>

          {/* Endpoints */}
          <section className="flex min-h-0 flex-col gap-2" aria-label="Endpoints">
            {activeService && (
              <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-semibold text-[var(--title)]">{activeService.name}</span>
                  <span className="code-block block truncate text-[11.5px] text-[var(--muted)]">{activeService.baseUrl ?? 'sem URL base'}{activeService.sourceFormat ? ` · ${SOURCE_FORMAT_LABELS[activeService.sourceFormat] ?? activeService.sourceFormat}` : ''}</span>
                </span>
                {authBadge(activeService)}
                <Button size="sm" variant="outline" asChild><Link href={`/endpoints/services/${activeService.id}/auth`}><KeyRound className="size-3.5" /> Autenticação</Link></Button>
                <IconButton size="sm" aria-label={`Editar ${activeService.name}`} onClick={() => { setEditingService(activeService); setServiceDialogOpen(true); }}><Pencil /></IconButton>
                <IconButton size="sm" aria-label={`Excluir ${activeService.name}`} className="hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]" onClick={() => { setDeleteWithEndpoints(false); setDeletingService(activeService); }}><Trash2 /></IconButton>
              </div>
            )}

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--placeholder)]" aria-hidden="true" />
                <Input type="search" aria-label="Buscar endpoint" placeholder="Buscar endpoint, caminho…" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              <div className="flex flex-wrap gap-1" role="group" aria-label="Método">
                <button type="button" aria-pressed={method === 'all'} className={chip(method === 'all')} onClick={() => setMethod('all')}>Todos</button>
                {methods.map(([m, n]) => <button key={m} type="button" aria-pressed={method === m} className={chip(method === m)} onClick={() => setMethod(method === m ? 'all' : m)}>{m} {n}</button>)}
                {drafts > 0 && <button type="button" aria-pressed={draftsOnly} className={chip(draftsOnly)} onClick={() => setDraftsOnly(!draftsOnly)}>Rascunhos {drafts}</button>}
              </div>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-2 md:grid-rows-1 md:grid-cols-[minmax(160px,200px)_minmax(0,1fr)]">
              {/* Categorias pelo caminho */}
              <label className="md:hidden">
                <span className="sr-only">Categoria</span>
                <select className="h-10 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px]" value={category} onChange={(e) => setCategory(e.target.value)}>
                  {[['all', scoped.length] as [string, number], ...categories].map(([c, n]) => <option key={c} value={c}>{c === 'all' ? 'Todas as categorias' : c} ({n})</option>)}
                </select>
              </label>
              <div className="hidden gap-1 md:relative md:flex md:flex-col md:overflow-y-auto md:overflow-x-hidden md:rounded-[var(--radius-control)] md:border md:border-[var(--border)] md:bg-[var(--surface)] md:p-1" role="group" aria-label="Categorias">
                {[['all', scoped.length] as [string, number], ...categories].map(([c, n]) => (
                  <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}
                    className={cn('flex shrink-0 items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-[12.5px] max-md:border max-md:border-[var(--border)]', category === c ? 'bg-[var(--surface-warm)] font-semibold text-[var(--title)]' : 'text-[var(--text)] hover:bg-[var(--surface-muted)]')}>
                    <span className="truncate">{c === 'all' ? 'Todas as categorias' : c}</span><span className="tabular-nums text-[11.5px] text-[var(--muted)]">{n}</span>
                  </button>
                ))}
              </div>

              <div ref={listRef} className="flex min-h-0 flex-col rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)]">
                {listed.length > 0 && (
                  <div className="flex min-h-10 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-footer)]/60 px-3 py-1.5 text-[12px]">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <Checkbox
                        aria-label={allVisibleSelected ? 'Desmarcar endpoints visíveis' : 'Selecionar endpoints visíveis'}
                        checked={allVisibleSelected ? true : someVisibleSelected ? 'indeterminate' : false}
                        onCheckedChange={() => toggleSelectVisible()}
                      />
                      {selectedIds.size > 0 ? (
                        <>
                          <span className="font-medium text-[var(--title)] tabular-nums">
                            {selectedIds.size} {selectedIds.size === 1 ? 'selecionado' : 'selecionados'}
                          </span>
                          {allVisibleSelected && listed.length > visible.length && selectedInListedCount < listed.length && (
                            <button
                              type="button"
                              onClick={selectAllListed}
                              className="cursor-pointer font-medium text-[var(--accent-strong)] underline-offset-2 hover:underline"
                            >
                              Selecionar todos os {listed.length} filtrados
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setSelectedIds(new Set())}
                            className="cursor-pointer text-[var(--muted)] hover:text-[var(--title)]"
                          >
                            Limpar
                          </button>
                        </>
                      ) : (
                        <span className="text-[var(--muted)] tabular-nums">
                          {listed.length} {listed.length === 1 ? 'endpoint' : 'endpoints'}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {selectedIds.size > 0 ? (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            loading={bulkLoading}
                            onClick={() => runBulkEnabled([...selectedIds], true)}
                          >
                            <CheckCircle2 className="size-3.5" /> Ativar ({selectedIds.size})
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            loading={bulkLoading}
                            onClick={() => runBulkEnabled([...selectedIds], false)}
                          >
                            <Power className="size-3.5" /> Desativar
                          </Button>
                        </>
                      ) : listedDraftIds.length > 0 ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          loading={bulkLoading}
                          onClick={() => runBulkEnabled(listedDraftIds, true)}
                        >
                          <CheckCircle2 className="size-3.5" /> Ativar {listedDraftIds.length} {listedDraftIds.length === 1 ? 'rascunho' : 'rascunhos'}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                )}

                {listed.length === 0 ? (
                  <div className="grid flex-1 place-items-center p-6 text-center text-[13px] text-[var(--muted)]">
                    <div>
                      <p>Nenhum endpoint com esses filtros.</p>
                      <Button variant="link" onClick={() => { setQ(''); setMethod('all'); setCategory('all'); setDraftsOnly(false); }}>Limpar filtros</Button>
                    </div>
                  </div>
                ) : (
                  <ul className="relative min-h-0 flex-1 divide-y divide-[var(--border)] overflow-y-auto">
                    {visible.map((e) => {
                      const isToggling = togglingIds.has(e.id);
                      const isSelected = selectedIds.has(e.id);
                      return (
                        <li key={e.id} className={cn('flex h-12 items-center gap-2.5 px-3 hover:bg-[var(--surface-muted)]', isSelected && 'bg-[var(--accent-soft)]/35')}>
                          <Checkbox
                            aria-label={`Selecionar ${e.name}`}
                            checked={isSelected}
                            onCheckedChange={(v) => toggleSelectOne(e.id, Boolean(v))}
                          />
                          <Link href={`/endpoints/${e.id}`} className="flex h-full min-w-0 flex-1 items-center gap-3">
                            <span className="w-14 shrink-0"><HttpMethodBadge method={e.method} /></span>
                            <span className="min-w-0 flex-1">
                              <span className="flex items-center gap-2 truncate text-[13px] font-medium text-[var(--title)]">{e.name}{!e.enabled && <Badge variant="neutral">Rascunho</Badge>}</span>
                              <span className="code-block block truncate text-[11.5px] text-[var(--muted)]">{pathOf(e.url)}</span>
                            </span>
                            {apiFilter === 'all' && e.service && <span className="hidden shrink-0 text-[11.5px] text-[var(--muted)] xl:inline">{e.service.name}</span>}
                          </Link>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={e.enabled}
                            aria-label={e.enabled ? `Desativar ${e.name}` : `Ativar ${e.name}`}
                            title={e.enabled ? 'Endpoint ativo (clique para desativar)' : 'Rascunho inativo (clique para ativar)'}
                            disabled={isToggling || bulkLoading}
                            onClick={() => toggleEndpointEnabled(e)}
                            className={cn(
                              'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50',
                              e.enabled
                                ? 'border-[var(--success)] bg-[var(--success)]'
                                : 'border-[var(--border-strong)] bg-[var(--surface-muted)]',
                            )}
                          >
                            <span
                              className={cn(
                                'pointer-events-none block size-3.5 rounded-full bg-white shadow-sm transition-transform',
                                e.enabled ? 'translate-x-4' : 'translate-x-0.5',
                              )}
                            />
                          </button>
                          <Link href={`/endpoints/${e.id}`} aria-label={`Abrir ${e.name}`} className="shrink-0 text-[var(--muted)] hover:text-[var(--title)]">
                            <ArrowRight className="size-3.5" aria-hidden="true" />
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {pages > 1 && (
                  <div className="flex h-10 shrink-0 items-center justify-between border-t border-[var(--border)] px-3 text-[12.5px] text-[var(--muted)]">
                    <span className="tabular-nums">{current * perPage + 1}–{Math.min(listed.length, (current + 1) * perPage)} de {listed.length}</span>
                    <span className="flex items-center gap-1">
                      <IconButton size="sm" aria-label="Página anterior" disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeft /></IconButton>
                      <span className="tabular-nums">{current + 1}/{pages}</span>
                      <IconButton size="sm" aria-label="Próxima página" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}><ChevronRight /></IconButton>
                    </span>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      <RestServiceDialog
        open={serviceDialogOpen}
        onOpenChange={setServiceDialogOpen}
        initial={editingService}
        onSaved={() => {
          void servicesApi.reload();
        }}
      />

      <Dialog open={Boolean(deletingService)} onOpenChange={(o) => !o && !deleting && setDeletingService(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Excluir {deletingService?.definitionId ? 'instância' : 'API'} {deletingService?.name}?</DialogTitle>
            <DialogDescription>
              {deletingService?.definitionId
                ? `A exclusão é permanente e inclui os ${deletingService.endpointCount} endpoints e as credenciais desta instância.`
                : 'Escolha se deseja manter os endpoints desta API como avulsos ou excluí-los permanentemente junto com a API.'}
            </DialogDescription>
          </DialogHeader>
          {!deletingService?.definitionId && <DialogBody>
            <label className="flex cursor-pointer items-start gap-2.5 text-[13px] text-[var(--title)]">
              <Checkbox checked={deleteWithEndpoints} onCheckedChange={(v) => setDeleteWithEndpoints(Boolean(v))} />
              <span>
                Excluir também os <strong>{deletingService?.endpointCount ?? 0}</strong> endpoints desta API
              </span>
            </label>
          </DialogBody>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingService(null)} disabled={deleting}>
              Cancelar
            </Button>
            <Button variant="destructive" loading={deleting} onClick={confirmDeleteService}>
              {deletingService?.definitionId ? 'Excluir instância' : 'Excluir API'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
