'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Download,
  ImagePlus,
  Plug,
  Plus,
  Search,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import { toast } from 'react-toastify';
import { ConnectorLogo, TemplateLogoDialog } from '@/components/connector-logo';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import {
  INSTALLATION_STATUS_LABEL,
  InstallationStatusBadge,
  TRANSPORT_LABEL,
} from '@/components/status';
import { TemplateDialog } from '@/components/template-form';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Card, CardFooter } from '@/components/ui/card';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { DataTablePagination, usePagination } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, errorMessage } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { formatDate, relativeTime, useApi } from '@/lib/hooks';
import type { InstallationStatus, InstallationSummary, Template } from '@/lib/types';
import { cn } from '@/lib/utils';

type TabKey = 'all' | 'installed' | 'available' | 'mine';

const MOSAIC_PAGE_SIZE = 12;
const STATUS_FILTERS: (InstallationStatus | 'all')[] = ['all', 'ok', 'error', 'needs_auth', 'pending', 'disabled'];
const REVIEW_STATUS = {
  pending: ['warning', 'Em revisão'],
  approved: ['positive', 'Aprovado'],
  rejected: ['destructive', 'Recusado'],
} as const;

const selectCls =
  'h-8 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12.5px] text-[var(--title)] outline-none focus-visible:border-[var(--accent)] focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]';

function installedOf(installs: InstallationSummary[] | null | undefined, t: Template) {
  return installs?.find((i) => i.template && (i.template.id === t.id || i.template.slug === t.slug)) ?? null;
}

function MosaicSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }).map((_, idx) => (
        <Skeleton key={idx} className="h-52 w-full rounded-[var(--radius-card)]" />
      ))}
    </div>
  );
}

export default function ConnectorsPage() {
  const me = useMe();
  const installs = useApi<InstallationSummary[]>('/installations', { pollMs: 15000 });
  const catalog = useApi<Template[]>('/catalog');
  const mine = useApi<Template[]>('/templates/mine');

  const [tab, setTab] = useState<TabKey>('all');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | 'builtin' | 'stdio' | 'remote'>('all');
  const [statusFilter, setStatusFilter] = useState<InstallationStatus | 'all'>('all');
  const [dialog, setDialog] = useState<{ base: Template | null } | null>(null);
  const [logoDialog, setLogoDialog] = useState<Template | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const canManageTemplate = me.role === 'admin' && me.mfaEnabled;

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get('oauth') === 'error') {
      toast.error(`Não foi possível conectar: ${p.get('reason') ?? 'erro desconhecido'}`);
      window.history.replaceState(null, '', '/installations');
    }
    const requestedTab = p.get('tab');
    if (requestedTab === 'installed' || requestedTab === 'available' || requestedTab === 'mine') {
      setTab(requestedTab);
    }
  }, []);

  async function removeTemplate(t: Template) {
    const desc =
      t.installCount > 0
        ? `Este conector será removido do catálogo e ${t.installCount} ${t.installCount === 1 ? 'instalação ativa será removida e desconectada' : 'instalações ativas serão removidas e desconectadas'}. Essa ação não pode ser desfeita.`
        : 'Este conector será removido permanentemente do catálogo. Essa ação não pode ser desfeita.';
    const ok = await confirmAction({
      title: `Excluir ${t.name}?`,
      description: desc,
      destructive: true,
      confirmLabel: 'Excluir',
    });
    if (!ok) return;
    setDeletingId(t.id);
    try {
      await api.del(`/admin/templates/${t.id}`);
      toast.success('Conector excluído do catálogo.');
      await Promise.all([catalog.reload(), mine.reload(), installs.reload()]);
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setDeletingId(null);
  }

  const catalogWithInstall = useMemo(
    () => (catalog.data ?? []).map((t) => ({ t, installed: installedOf(installs.data, t) })),
    [catalog.data, installs.data],
  );

  const installedList = installs.data ?? [];
  const availableCount = useMemo(
    () => catalogWithInstall.filter((x) => !x.installed).length,
    [catalogWithInstall],
  );

  const filteredCatalog = useMemo(() => {
    const term = q.trim().toLowerCase();
    return catalogWithInstall.filter(({ t, installed }) => {
      if (tab === 'available' && installed) return false;
      if (kind === 'builtin' && t.transport !== 'builtin') return false;
      if (kind === 'stdio' && t.transport !== 'stdio') return false;
      if (kind === 'remote' && t.transport !== 'http' && t.transport !== 'sse') return false;
      if (!term) return true;
      return `${t.name} ${t.slug} ${t.description} ${t.packageRef ?? ''} ${t.url ?? ''}`.toLowerCase().includes(term);
    });
  }, [catalogWithInstall, tab, kind, q]);

  const statusCounts = useMemo(() => {
    const c: Partial<Record<InstallationStatus, number>> = {};
    for (const i of installedList) c[i.status] = (c[i.status] ?? 0) + 1;
    return c;
  }, [installedList]);

  const filteredInstalled = useMemo(() => {
    const term = q.trim().toLowerCase();
    return installedList.filter((i) => {
      if (statusFilter !== 'all' && i.status !== statusFilter) return false;
      if (!term) return true;
      return `${i.name} ${i.slug} ${i.template?.packageRef ?? ''} ${i.url ?? ''}`.toLowerCase().includes(term);
    });
  }, [installedList, statusFilter, q]);

  const catalogPager = usePagination(filteredCatalog, {
    pageSize: MOSAIC_PAGE_SIZE,
    resetKey: `${tab}|${kind}|${q}`,
    itemLabel: 'conectores',
  });
  const installedPager = usePagination(filteredInstalled, {
    pageSize: MOSAIC_PAGE_SIZE,
    resetKey: `${statusFilter}|${q}`,
    itemLabel: 'conectores',
  });
  const minePager = usePagination(mine.data ?? [], {
    pageSize: MOSAIC_PAGE_SIZE,
    itemLabel: 'publicações',
  });

  const loading = catalog.loading || installs.loading;
  const error = catalog.error ?? installs.error;

  return (
    <>
      <PageHeader
        title="Conectores"
        description="Explore o catálogo de conectores, gerencie os já instalados e conecte servidores remotos por URL."
      >
        <Button variant="outline" onClick={() => setDialog({ base: null })}>
          <Upload className="h-3.5 w-3.5" /> Publicar no Catálogo
        </Button>
        <Button asChild>
          <Link href="/installations/remote">
            <Plus className="h-3.5 w-3.5" /> Conector Personalizado
          </Link>
        </Button>
      </PageHeader>

      {error && (
        <ErrorState
          message={error}
          onRetry={() => {
            void catalog.reload();
            void installs.reload();
          }}
        />
      )}

      <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)}>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="all">Catálogo ({catalogWithInstall.length})</TabsTrigger>
            <TabsTrigger value="installed">Instalados ({installedList.length})</TabsTrigger>
            <TabsTrigger value="available">Não instalados ({availableCount})</TabsTrigger>
            {(mine.data?.length ?? 0) > 0 && (
              <TabsTrigger value="mine">Minhas publicações ({mine.data!.length})</TabsTrigger>
            )}
          </TabsList>

          {tab !== 'mine' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-64">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  aria-label="Buscar conector"
                  placeholder="Buscar por nome, slug ou pacote"
                  className="pl-8"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>

              {(tab === 'all' || tab === 'available') && (
                <select
                  aria-label="Filtrar por tipo"
                  className={selectCls}
                  value={kind}
                  onChange={(e) => setKind(e.target.value as typeof kind)}
                >
                  <option value="all">Todos os tipos</option>
                  <option value="builtin">Nativo Plugway</option>
                  <option value="stdio">Pacotes (stdio)</option>
                  <option value="remote">Remotos (HTTP/SSE)</option>
                </select>
              )}
            </div>
          )}
        </div>

        {/* Catálogo completo e Não instalados */}
        {(tab === 'all' || tab === 'available') && (
          <TabsContent value={tab}>
            {loading && <MosaicSkeleton />}
            {!loading && !filteredCatalog.length && (
              <EmptyState
                icon={Plug}
                title={q || kind !== 'all' ? 'Nenhum conector encontrado' : 'Nenhum conector disponível nesta aba'}
                description={
                  q || kind !== 'all'
                    ? 'Tente ajustar os filtros ou adicione um conector personalizado por URL.'
                    : 'Todos os conectores do catálogo já estão instalados.'
                }
                action={
                  q || kind !== 'all' ? (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setQ('');
                        setKind('all');
                      }}
                    >
                      Limpar filtros
                    </Button>
                  ) : (
                    <Button asChild>
                      <Link href="/installations/remote">Conector Personalizado</Link>
                    </Button>
                  )
                }
              />
            )}
            {!loading && filteredCatalog.length > 0 && (
              <section className="space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {catalogPager.pageItems.map(({ t, installed }) => {
                    const builtin = t.transport === 'builtin';
                    const required = t.configSchema.filter((c) => c.required).length;
                    return (
                      <Card
                        key={t.id}
                        className="flex h-full flex-col justify-between transition-colors hover:border-[var(--border-strong)]"
                      >
                        <div className="flex flex-1 flex-col p-5 pb-4">
                          <div className="flex items-start gap-3.5">
                            <ConnectorLogo
                              logoUrl={t.logoUrl}
                              name={t.name}
                              transport={t.transport}
                              size="lg"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <h3 className="truncate text-[15px] font-semibold leading-5 text-[var(--title)]">
                                  {t.name}
                                </h3>
                                {installed && (
                                  <Badge variant="positive" className="shrink-0 gap-1">
                                    <Check className="h-3 w-3" aria-hidden="true" strokeWidth={2.5} /> Instalado
                                  </Badge>
                                )}
                              </div>
                              <p
                                className="code-block mt-1 truncate text-[11.5px] text-[var(--muted)]"
                                title={builtin ? 'nativo · APIs REST via Plugway' : (t.packageRef ?? t.url ?? undefined)}
                              >
                                {builtin ? 'nativo · APIs REST via Plugway' : (t.packageRef ?? t.url)}
                              </p>
                            </div>
                          </div>

                          <p className="mt-3.5 line-clamp-2 min-h-[2.5rem] text-[13px] leading-5 text-[var(--muted)]">
                            {t.description || 'Sem descrição.'}
                          </p>

                          <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
                            <Badge variant={builtin ? 'info' : 'outline'}>{TRANSPORT_LABEL[t.transport]}</Badge>
                            {t.upstreamAuth === 'oauth' && <Badge variant="golden">OAuth</Badge>}
                            {t.visibility === 'private' && <Badge variant="neutral">Privado</Badge>}
                            {required > 0 && (
                              <Badge variant="warning">
                                {required} campo{required > 1 ? 's' : ''}
                              </Badge>
                            )}
                          </div>
                        </div>

                        <CardFooter className="justify-between gap-2 px-5 py-3">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="tabular inline-flex items-center gap-1 text-[12px] text-[var(--muted)]"
                              title="Total de instalações"
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" /> {t.installCount}
                            </span>
                            {canManageTemplate && (
                              <IconButton
                                size="sm"
                                aria-label={`Alterar logo de ${t.name}`}
                                title="Alterar logo no catálogo"
                                className="text-[var(--muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--title)]"
                                onClick={() => setLogoDialog(t)}
                              >
                                <ImagePlus aria-hidden="true" />
                              </IconButton>
                            )}
                            {canManageTemplate && !builtin && (
                              <IconButton
                                size="sm"
                                aria-label={`Excluir ${t.name}`}
                                title="Excluir do catálogo"
                                className="text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                                loading={deletingId === t.id}
                                onClick={() => removeTemplate(t)}
                              >
                                <Trash2 aria-hidden="true" />
                              </IconButton>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            {installed ? (
                              <>
                                <Button asChild size="sm" variant="ghost">
                                  <Link
                                    href={`/installations/new?template=${t.id}`}
                                    title="Instalar uma nova instância com outra configuração"
                                  >
                                    Outra
                                  </Link>
                                </Button>
                                <Button asChild size="sm" variant="outline">
                                  <Link href={`/installations/${installed.id}`}>Abrir</Link>
                                </Button>
                              </>
                            ) : (
                              <Button asChild size="sm">
                                <Link href={`/installations/new?template=${t.id}`}>Instalar</Link>
                              </Button>
                            )}
                          </div>
                        </CardFooter>
                      </Card>
                    );
                  })}
                </div>

                <DataTablePagination {...catalogPager.pagination} />
              </section>
            )}
          </TabsContent>
        )}

        {/* Conectores instalados (catálogo + personalizados remotos) */}
        <TabsContent value="installed">
          {installedList.length > 0 && (
            <div role="radiogroup" aria-label="Filtrar por status" className="mb-4 flex flex-wrap gap-1.5">
              {STATUS_FILTERS.filter((f) => f === 'all' || statusCounts[f]).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={statusFilter === f}
                  onClick={() => setStatusFilter(f)}
                  className={cn(
                    'h-7.5 cursor-pointer rounded-md border px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]',
                    statusFilter === f
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)]',
                  )}
                >
                  {f === 'all' ? 'Todos' : INSTALLATION_STATUS_LABEL[f]}{' '}
                  <span className="tabular opacity-75">{f === 'all' ? installedList.length : statusCounts[f]}</span>
                </button>
              ))}
            </div>
          )}

          {loading && <MosaicSkeleton />}
          {!loading && !installedList.length && (
            <EmptyState
              icon={Plug}
              title="Nenhum conector instalado ainda"
              description="Escolha um conector no catálogo ou adicione um conector personalizado por URL."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="outline" onClick={() => setTab('available')}>
                    Explorar catálogo
                  </Button>
                  <Button asChild>
                    <Link href="/installations/remote">Conector Personalizado</Link>
                  </Button>
                </div>
              }
            />
          )}

          {!loading && installedList.length > 0 && !filteredInstalled.length && (
            <p className="py-10 text-center text-[13px] text-[var(--muted)]">
              Nenhum conector instalado com esse filtro.
            </p>
          )}

          {!loading && filteredInstalled.length > 0 && (
            <section className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {installedPager.pageItems.map((i) => {
                  const failing = Boolean(i.lastError) && i.status !== 'ok';
                  const builtin = i.transport === 'builtin';
                  return (
                    <Card
                      key={i.id}
                      className="flex h-full flex-col justify-between transition-colors hover:border-[var(--border-strong)]"
                    >
                      <div className="flex flex-1 flex-col p-5 pb-4">
                        <div className="flex items-start gap-3.5">
                          <Link
                            href={`/installations/${i.id}`}
                            className="shrink-0 focus-visible:outline-none"
                            tabIndex={-1}
                          >
                            <ConnectorLogo
                              logoUrl={i.logoUrl ?? i.template?.logoUrl}
                              name={i.name}
                              transport={i.transport}
                              size="lg"
                            />
                          </Link>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <Link
                                href={`/installations/${i.id}`}
                                className="truncate text-[15px] font-semibold leading-5 text-[var(--title)] hover:underline"
                              >
                                {i.name}
                              </Link>
                              <div className="shrink-0">
                                <InstallationStatusBadge status={i.status} />
                              </div>
                            </div>
                            <p className="code-block mt-1 truncate text-[11.5px] text-[var(--muted)]">{i.slug}</p>
                          </div>
                        </div>

                        <div className="mt-3.5 min-h-[2.5rem]">
                          {failing ? (
                            <p
                              className="line-clamp-2 text-[12.5px] leading-5 text-[var(--danger)]"
                              title={i.lastError ?? undefined}
                            >
                              {i.lastError}
                            </p>
                          ) : (
                            <p
                              className="code-block truncate text-[12px] leading-5 text-[var(--muted)]"
                              title={builtin ? 'Nativo Plugway · APIs REST' : (i.template?.packageRef ?? i.url ?? undefined)}
                            >
                              {builtin ? 'Nativo Plugway · APIs REST' : (i.template?.packageRef ?? i.url)}
                            </p>
                          )}
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[var(--muted)]">
                          <span className="inline-flex items-center gap-1.5">
                            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                            <strong className="tabular font-medium text-[var(--title)]">{i.toolCount}</strong>{' '}
                            {i.toolCount === 1 ? 'ferramenta' : 'ferramentas'}
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                            {relativeTime(i.toolsRefreshedAt)}
                          </span>
                        </div>
                      </div>

                      <CardFooter className="justify-between gap-2 px-5 py-3">
                        <Badge variant={builtin ? 'info' : 'outline'}>{TRANSPORT_LABEL[i.transport]}</Badge>
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/installations/${i.id}`}>Abrir</Link>
                        </Button>
                      </CardFooter>
                    </Card>
                  );
                })}
              </div>

              <DataTablePagination {...installedPager.pagination} />
            </section>
          )}
        </TabsContent>

        {/* Minhas publicações no catálogo */}
        <TabsContent value="mine">
          {mine.data && mine.data.length > 0 && (
            <section className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {minePager.pageItems.map((t) => {
                  const [tone, label] = REVIEW_STATUS[t.status];
                  return (
                    <Card
                      key={t.id}
                      className="flex h-full flex-col justify-between transition-colors hover:border-[var(--border-strong)]"
                    >
                      <div className="flex flex-1 flex-col p-5 pb-4">
                        <div className="flex items-start gap-3.5">
                          <ConnectorLogo
                            logoUrl={t.logoUrl}
                            name={t.name}
                            transport={t.transport}
                            size="lg"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="truncate text-[15px] font-semibold leading-5 text-[var(--title)]">
                                {t.name}
                              </h3>
                              <div className="shrink-0">
                                <StatusBadge tone={tone} label={label} />
                              </div>
                            </div>
                            <p className="code-block mt-1 truncate text-[11.5px] text-[var(--muted)]">
                              {t.packageRef ?? t.url}
                            </p>
                          </div>
                        </div>

                        {t.reviewNote ? (
                          <p className="mt-3.5 line-clamp-2 text-[12.5px] leading-5 text-[var(--muted)]">
                            Nota: {t.reviewNote}
                          </p>
                        ) : (
                          <p className="mt-3.5 line-clamp-2 text-[12.5px] leading-5 text-[var(--muted)]">
                            {t.description || 'Sem descrição.'}
                          </p>
                        )}
                      </div>

                      <CardFooter className="justify-between gap-2 px-5 py-3">
                        <span className="text-[12px] text-[var(--muted)]">Enviado em {formatDate(t.createdAt)}</span>
                        <Button size="sm" variant="outline" onClick={() => setDialog({ base: t })}>
                          Nova versão
                        </Button>
                      </CardFooter>
                    </Card>
                  );
                })}
              </div>

              <DataTablePagination {...minePager.pagination} />
            </section>
          )}
        </TabsContent>
      </Tabs>

      {dialog && (
        <TemplateDialog
          key={dialog.base?.id ?? 'new'}
          open
          base={dialog.base}
          onOpenChange={(v) => !v && setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void catalog.reload();
            void mine.reload();
          }}
        />
      )}

      {logoDialog && (
        <TemplateLogoDialog
          template={logoDialog}
          onClose={() => setLogoDialog(null)}
          onSaved={() => {
            setLogoDialog(null);
            void catalog.reload();
            void installs.reload();
            void mine.reload();
          }}
        />
      )}
    </>
  );
}
