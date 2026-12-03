'use client';

import Link from 'next/link';
import { MotionConfig } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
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
import { CardFooter } from '@/components/ui/card';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { DataTablePagination, usePagination } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { CategoryDirectory, MobileCategoryDirectory, searchText } from './category-directory';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, errorMessage, oauthReason } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { formatDate, relativeTime, useApi } from '@/lib/hooks';
import type { InstallationStatus, InstallationSummary, Template } from '@/lib/types';
import { cn } from '@/lib/utils';

type TabKey = 'all' | 'installed' | 'available' | 'mine';

const DEFAULT_COLS = 4;
const DEFAULT_PAGE_SIZE = 8;
/** Altura conservadora de cada card compacto + folga para garantir zero barra de rolagem vertical. */
const ESTIMATED_CARD_HEIGHT = 228;
const MOBILE_CARD_HEIGHT = 76;
const GRID_GAP_PX = 14;
/** Espaço reservado abaixo do grid: margem + barra de paginação + padding inferior do shell. */
const RESERVED_BOTTOM_PX = 92;

const STATUS_FILTERS: (InstallationStatus | 'all')[] = ['all', 'ok', 'error', 'needs_auth', 'pending', 'disabled'];
const REVIEW_STATUS = {
  pending: ['warning', 'Em revisão'],
  approved: ['positive', 'Aprovado'],
  rejected: ['destructive', 'Recusado'],
} as const;

function installedOf(installs: InstallationSummary[] | null | undefined, t: Template) {
  return installs?.find((i) => i.template && (i.template.id === t.id || i.template.slug === t.slug)) ?? null;
}

/**
 * Calcula colunas e quantidade de cards por página conforme a largura útil do container
 * e a altura disponível. Em coluna única, prioriza a rolagem entre conectores.
 */
function useViewportMosaicLayout(containerRef: React.RefObject<HTMLDivElement | null>, recalcKey: string) {
  const [layout, setLayout] = useState<{ cols: number; pageSize: number; measured: boolean }>({
    cols: DEFAULT_COLS,
    pageSize: DEFAULT_PAGE_SIZE,
    measured: false,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const compute = () => {
      const rect = el.getBoundingClientRect();
      const width = rect.width;
      if (width <= 0) return;

      const cols = Math.max(1, Math.min(6, Math.floor((width + GRID_GAP_PX) / (290 + GRID_GAP_PX))));

      const maxRows = 4;
      const documentTop = rect.top + window.scrollY;
      const availableHeight = Math.max(ESTIMATED_CARD_HEIGHT, window.innerHeight - documentTop - RESERVED_BOTTOM_PX);
      const fitRows = Math.max(1, Math.floor((availableHeight + GRID_GAP_PX) / (ESTIMATED_CARD_HEIGHT + GRID_GAP_PX)));
      const rows = Math.min(maxRows, fitRows);
      // UX-01: em coluna única o card fica compacto (sem descrição/selos) e a página traz só o que cabe na tela.
      const mobileRows = Math.max(2, Math.floor((window.innerHeight - documentTop - RESERVED_BOTTOM_PX + GRID_GAP_PX) / (MOBILE_CARD_HEIGHT + GRID_GAP_PX)));
      const pageSize = cols === 1 ? mobileRows : cols * rows;

      setLayout((prev) =>
        prev.measured && prev.cols === cols && prev.pageSize === pageSize ? prev : { cols, pageSize, measured: true },
      );
    };

    const raf = window.requestAnimationFrame(compute);
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    window.addEventListener('resize', compute);
    return () => {
      window.cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', compute);
    };
  }, [containerRef, recalcKey]);

  return layout;
}

function MosaicSkeleton({ cols, count, measured }: { cols: number; count: number; measured: boolean }) {
  return (
    <div
      className={cn('grid gap-3.5', !measured && 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4')}
      style={measured ? { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` } : undefined}
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div key={idx} className="grid min-h-48 content-start gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          <div className="flex items-center gap-3"><Skeleton className="size-10" /><Skeleton className="h-5 w-1/2" /></div>
          <Skeleton className="h-3 w-full" /><Skeleton className="h-3 w-3/4" />
          <Skeleton className="mt-3 h-7 w-20 justify-self-end" />
        </div>
      ))}
    </div>
  );
}

export default function ConnectorsPage() {
  const me = useMe();
  const installs = useApi<InstallationSummary[]>('/installations', { pollMs: 15000 });
  const catalog = useApi<Template[]>('/catalog');
  const mine = useApi<Template[]>('/templates/mine');

  const [category, setCategory] = useState<string | null>(null);
  const [tab, setTab] = useState<TabKey>('all');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | 'builtin' | 'stdio' | 'remote'>('all');
  const [statusFilter, setStatusFilter] = useState<InstallationStatus | 'all'>('all');
  const [dialog, setDialog] = useState<{ base: Template | null } | null>(null);
  const [logoDialog, setLogoDialog] = useState<Template | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const mosaicAnchorRef = useRef<HTMLDivElement | null>(null);
  const canManageTemplate = me.role === 'admin' && me.mfaEnabled;

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get('oauth') === 'error') {
      toast.error(`Não foi possível conectar: ${oauthReason(p.get('reason'))}`, { autoClose: 12000 });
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

  const matchingCatalog = useMemo(() => {
    const term = searchText(q);
    return catalogWithInstall.filter(({ t, installed }) => {
      if (tab === 'available' && installed) return false;
      if (kind === 'builtin' && t.transport !== 'builtin') return false;
      if (kind === 'stdio' && t.transport !== 'stdio') return false;
      if (kind === 'remote' && t.transport !== 'http' && t.transport !== 'sse') return false;
      if (!term) return true;
      return searchText(`${t.name} ${t.slug} ${t.category ?? ''} ${t.description} ${t.packageRef ?? ''} ${t.url ?? ''}`).includes(term);
    });
  }, [catalogWithInstall, tab, kind, q]);

  const statusCounts = useMemo(() => {
    const c: Partial<Record<InstallationStatus, number>> = {};
    for (const i of installedList) c[i.status] = (c[i.status] ?? 0) + 1;
    return c;
  }, [installedList]);

  const matchingInstalled = useMemo(() => {
    const term = searchText(q);
    return installedList.filter((i) => {
      if (statusFilter !== 'all' && i.status !== statusFilter) return false;
      if (!term) return true;
      return searchText(`${i.name} ${i.slug} ${i.template?.category ?? ''} ${i.template?.packageRef ?? ''} ${i.url ?? ''}`).includes(term);
    });
  }, [installedList, statusFilter, q]);

  const publications = mine.data ?? [];
  const term = searchText(q);
  const matchingMine = publications.filter((t) => searchText(`${t.name} ${t.slug} ${t.category} ${t.packageRef ?? ''}`).includes(term));
  const categoryName = (name?: string | null) => name || 'Sem categoria';
  const matchesCategory = (name?: string | null) => category === null || categoryName(name) === category;
  const isCatalog = tab === 'all' || tab === 'available';
  const sourceCategories = tab === 'installed' ? installedList.map(i => i.template?.category)
    : tab === 'mine' ? publications.map(t => t.category) : (catalog.data ?? []).map(t => t.category);
  const matchingCategories = tab === 'installed' ? matchingInstalled.map(i => i.template?.category)
    : tab === 'mine' ? matchingMine.map(t => t.category) : matchingCatalog.map(({ t }) => t.category);
  const counts = new Map(sourceCategories.map(name => [categoryName(name), 0]));
  for (const raw of matchingCategories) {
    const name = categoryName(raw);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const categories = Array.from(counts).sort(([a], [b]) => a.localeCompare(b, 'pt-BR'));
  const directory = { categories, total: matchingCategories.length, value: category, onChange: setCategory };
  const filteredCatalog = matchingCatalog.filter(({ t }) => matchesCategory(t.category));
  const filteredInstalled = matchingInstalled.filter(i => matchesCategory(i.template?.category));
  const filteredMine = matchingMine.filter(t => matchesCategory(t.category));
  const hasFilters = Boolean(q || kind !== 'all' || category !== null);
  const showCategories = isCatalog || sourceCategories.length > 0;

  const { cols, pageSize, measured } = useViewportMosaicLayout(
    mosaicAnchorRef,
    `${tab}|${installedList.length > 0 ? 1 : 0}`,
  );
  const gridClass = cn('grid gap-3.5 motion-safe:animate-[fade-in_160ms_ease-out]', !measured && 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4');
  const gridStyle = measured ? { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` } : undefined;

  const catalogPager = usePagination(filteredCatalog, {
    pageSize,
    resetKey: `${tab}|${kind}|${q}|${category ?? ''}`,
    itemLabel: 'conectores',
  });
  const installedPager = usePagination(filteredInstalled, {
    pageSize,
    resetKey: `${statusFilter}|${q}|${category}`,
    itemLabel: 'conectores',
  });
  const minePager = usePagination(filteredMine, {
    resetKey: `${q}|${category}`,
    pageSize,
    itemLabel: 'publicações',
  });

  const loading = catalog.loading || installs.loading;
  const error = catalog.error ?? installs.error;

  return (
    <MotionConfig reducedMotion="user">
      <PageHeader
        title="Conectores"
        description="Explore o catálogo de conectores, gerencie os já instalados e conecte servidores remotos por URL."
      >
        <Button variant="outline" className="max-sm:min-h-11" onClick={() => setDialog({ base: null })}>
          <Upload className="h-3.5 w-3.5" /> Publicar conector
        </Button>
        <Button asChild className="max-sm:min-h-11">
          <Link href="/installations/remote">
            <Plus className="h-3.5 w-3.5" /> Conectar por URL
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

      <Tabs value={tab} onValueChange={(v) => { setTab(v as TabKey); setCategory(null); }}>
        <div className="mb-4 flex flex-col items-start gap-2">
          <TabsList aria-label="Visualização de conectores" className="grid h-auto w-full grid-cols-3 rounded-lg p-1 max-sm:[&>button]:px-1 max-sm:[&>button]:text-[12px] max-sm:[&>button]:whitespace-normal max-sm:[&>button]:leading-tight sm:flex sm:w-fit sm:rounded-full [&>button]:h-11 sm:[&>button]:h-8 [&>button]:rounded-md sm:[&>button]:rounded-full">
            <TabsTrigger value="all">Catálogo ({catalogWithInstall.length})</TabsTrigger>
            <TabsTrigger value="installed">Instalados ({installedList.length})</TabsTrigger>
            <TabsTrigger value="available">Não instalados ({availableCount})</TabsTrigger>
            {(mine.data?.length ?? 0) > 0 && (
              <TabsTrigger value="mine">Minhas publicações ({mine.data!.length})</TabsTrigger>
            )}
          </TabsList>

          {showCategories && (
            <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:items-center">
              <div className="relative col-span-2 sm:min-w-40 sm:flex-1">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  aria-label="Buscar conector"
                  placeholder="Buscar por nome, categoria ou pacote"
                  className="h-11 pl-8 sm:h-10"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>

              {isCatalog && (
                  <SearchSelect aria-label="Filtrar por tipo" value={kind} onValueChange={(value) => setKind(value as typeof kind)} className="h-11 min-w-0 sm:h-10 sm:w-48">
                    <option value="all">Todos os tipos</option>
                    <option value="builtin">Nativo Plugway</option>
                    <option value="stdio">Pacotes (stdio)</option>
                    <option value="remote">Remotos (HTTP/SSE)</option>
                  </SearchSelect>
              )}
              <MobileCategoryDirectory {...directory} />
            </div>
          )}
        </div>

        {tab === 'installed' && installedList.length > 0 && (
          <div role="group" aria-label="Filtrar por status" className="mb-3.5 flex flex-wrap gap-1.5">
            {STATUS_FILTERS.filter((f) => f === 'all' || statusCounts[f]).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={statusFilter === f}
                onClick={() => setStatusFilter(f)}
                className={cn(
                  'min-h-11 sm:min-h-8 cursor-pointer rounded-md border px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]',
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

        <div className={cn(showCategories && 'xl:grid xl:grid-cols-[clamp(13rem,17vw,17rem)_minmax(0,1fr)] xl:items-start xl:gap-6')}>
          {showCategories && (
            <aside aria-label="Categorias do catálogo" className="hidden min-w-0 xl:block">
              <h2 className="mb-2 text-sm font-semibold text-[var(--title)]">Categorias</h2>
              <CategoryDirectory key={tab} {...directory} />
            </aside>
          )}
          <div className="min-w-0" ref={mosaicAnchorRef}>
          {/* Catálogo completo e Não instalados */}
          {(tab === 'all' || tab === 'available') && (
            <TabsContent key={tab} value={tab}>
              {loading && <MosaicSkeleton cols={cols} count={pageSize} measured={measured} />}
              {!error && !loading && !filteredCatalog.length && (
                <EmptyState
                  icon={Plug}
                  title={hasFilters ? 'Nenhum conector encontrado' : 'Nenhum conector disponível nesta aba'}
                  description={
                    hasFilters
                      ? 'Tente ajustar os filtros ou adicione um conector personalizado por URL.'
                      : tab === 'available' ? 'Todos os conectores do catálogo já estão instalados.' : 'Adicione um conector personalizado por URL para começar.'
                  }
                  action={
                    hasFilters ? (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setQ('');
                          setKind('all');
                          setCategory(null);
                        }}
                      >
                        Limpar filtros
                      </Button>
                    ) : (
                      <Button asChild>
                        <Link href="/installations/remote">Conector personalizado</Link>
                      </Button>
                    )
                  }
                />
              )}
              {!loading && filteredCatalog.length > 0 && (
                <section className="space-y-3.5">
                  <div key={catalogPager.pagination.page} className={gridClass} style={gridStyle}>
                    {catalogPager.pageItems.map(({ t, installed }) => {
                      const builtin = t.transport === 'builtin';
                      const required = t.configSchema.filter((c) => c.required).length;
                      return (
                        <article
                          key={t.id}
                          className="flex h-full min-w-0 flex-col justify-between rounded-xl border max-sm:flex-row max-sm:items-center border-[var(--border)] bg-[var(--surface)] transition-colors hover:border-[var(--border-strong)] focus-within:border-[var(--accent)]"
                        >
                          <div className="flex min-w-0 flex-1 flex-col p-4 pb-3 max-sm:p-3">
                            <div className="flex items-start gap-3">
                              <ConnectorLogo
                                logoUrl={t.logoUrl}
                                name={t.name}
                                transport={t.transport}
                                size="md"
                              />
                              <div className="min-w-0 flex-1">
                                <h3 className="break-words text-base font-semibold leading-snug max-sm:text-[15px] tracking-[-0.015em] text-[var(--title)]">
                                  <Link
                                    href={installed ? `/installations/${installed.id}` : `/installations/new?template=${t.id}`}
                                    className="rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                                  >
                                    {t.name}
                                  </Link>
                                </h3>
                                <p
                                  className="mt-1 truncate text-xs text-[var(--muted)]"
                                  title={[t.category, t.packageRef ?? t.url].filter(Boolean).join(' · ')}
                                >
                                  {t.category || TRANSPORT_LABEL[t.transport]}
                                </p>
                              </div>
                            </div>

                            <p className="mt-3 line-clamp-2 min-h-11 max-sm:hidden text-sm leading-[1.375rem] text-[var(--muted)]">
                              {t.description || 'Sem descrição.'}
                            </p>

                            <div className="mt-2.5 flex flex-wrap items-center gap-1.5 max-sm:hidden">
                              {t.official && (
                                <Badge variant="golden" title="Conector oficial do Plugway: o app OAuth já está configurado, é só autorizar.">
                                  Oficial
                                </Badge>
                              )}
                              <Badge variant={builtin ? 'info' : 'outline'}>{TRANSPORT_LABEL[t.transport]}</Badge>
                              {installed && (
                                <Badge variant="positive" className="shrink-0 gap-1">
                                  <Check className="h-3 w-3" aria-hidden="true" strokeWidth={2.5} /> Instalado
                                </Badge>
                              )}
                              {t.upstreamAuth === 'oauth' && <Badge variant="golden">OAuth</Badge>}
                              {t.visibility === 'private' && <Badge variant="neutral">Privado</Badge>}
                              {required > 0 && (
                                <Badge variant="warning">
                                  {required} campo{required > 1 ? 's' : ''}
                                </Badge>
                              )}
                            </div>
                          </div>

                          <CardFooter className="flex-wrap justify-between gap-2 rounded-b-xl bg-transparent px-4 py-2.5 max-sm:shrink-0 max-sm:flex-nowrap max-sm:border-0 max-sm:bg-transparent max-sm:py-0 max-sm:pl-0 max-sm:pr-3 max-sm:[&>*:first-child]:hidden">
                            <div className="flex items-center gap-1">
                              <span
                                className="tabular inline-flex items-center gap-1 text-[11.5px] text-[var(--muted)]"
                                title="Total de instalações"
                              >
                                <Download className="h-3.5 w-3.5" aria-hidden="true" /> {t.installCount}
                              </span>
                              {canManageTemplate && !t.official && (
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
                              {canManageTemplate && !builtin && !t.official && (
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

                            <div className="flex items-center gap-1">
                              {installed ? (
                                <>
                                  <Button asChild size="sm" variant="ghost">
                                    <Link
                                      href={`/installations/new?template=${t.id}`}
                                      title="Instalar uma nova instância com outra configuração"
                                    >
                                      Nova instância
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
                        </article>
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
            {loading && <MosaicSkeleton cols={cols} count={pageSize} measured={measured} />}
            {!error && !loading && !installedList.length && (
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
                      <Link href="/installations/remote">Conector personalizado</Link>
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
              <section className="space-y-3.5">
                <div key={installedPager.pagination.page} className={gridClass} style={gridStyle}>
                  {installedPager.pageItems.map((i) => {
                    const failing = Boolean(i.lastError) && i.status !== 'ok';
                    const builtin = i.transport === 'builtin';
                    return (
                      <article
                        key={i.id}
                        className="flex h-full min-w-0 flex-col justify-between rounded-xl border max-sm:flex-row max-sm:items-center border-[var(--border)] bg-[var(--surface)] transition-colors hover:border-[var(--border-strong)] focus-within:border-[var(--accent)]"
                      >
                        <div className="flex min-w-0 flex-1 flex-col p-4 pb-3 max-sm:p-3">
                          <div className="flex items-start gap-3">
                            <Link
                              href={`/installations/${i.id}`}
                              className="shrink-0 focus-visible:outline-none"
                              tabIndex={-1}
                            >
                              <ConnectorLogo
                                logoUrl={i.logoUrl ?? i.template?.logoUrl}
                                name={i.name}
                                transport={i.transport}
                                size="md"
                              />
                            </Link>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-1.5">
                                <Link
                                  href={`/installations/${i.id}`}
                                  className="min-w-0 break-words text-base font-semibold leading-snug tracking-[-0.015em] text-[var(--title)] hover:underline"
                                >
                                  {i.name}
                                </Link>
                                <div className="shrink-0">
                                  <InstallationStatusBadge status={i.status} />
                                </div>
                              </div>
                              <p className="code-block mt-0.5 truncate text-[11px] text-[var(--muted)]">{i.slug}</p>
                            </div>
                          </div>

                          <div className="mt-2.5 h-[36px]">
                            {failing ? (
                              <p
                                className="line-clamp-2 text-[12px] leading-[18px] text-[var(--danger)]"
                                title={i.lastError ?? undefined}
                              >
                                {i.lastError}
                              </p>
                            ) : (
                              <p
                                className="code-block truncate text-[11.5px] leading-[18px] text-[var(--muted)]"
                                title={builtin ? 'Nativo Plugway · APIs REST' : (i.template?.packageRef ?? i.url ?? undefined)}
                              >
                                {builtin ? 'Nativo Plugway · APIs REST' : (i.template?.packageRef ?? i.url)}
                              </p>
                            )}
                          </div>

                          <div className="mt-2.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11.5px] text-[var(--muted)]">
                            <span className="inline-flex items-center gap-1">
                              <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                              <strong className="tabular font-medium text-[var(--title)]">{i.toolCount}</strong>{' '}
                              {i.toolCount === 1 ? 'ferramenta' : 'ferramentas'}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                              {relativeTime(i.toolsRefreshedAt)}
                            </span>
                          </div>
                        </div>

                        <CardFooter className="flex-wrap justify-between gap-2 rounded-b-xl bg-transparent px-4 py-2.5 max-sm:shrink-0 max-sm:flex-nowrap max-sm:border-0 max-sm:bg-transparent max-sm:py-0 max-sm:pl-0 max-sm:pr-3 max-sm:[&>*:first-child]:hidden">
                          <Badge variant={builtin ? 'info' : 'outline'}>{TRANSPORT_LABEL[i.transport]}</Badge>
                          <Button asChild size="sm" variant="outline">
                            <Link href={`/installations/${i.id}`}>Abrir</Link>
                          </Button>
                        </CardFooter>
                      </article>
                    );
                  })}
                </div>

                <DataTablePagination {...installedPager.pagination} />
              </section>
            )}
          </TabsContent>

          {/* Minhas publicações no catálogo */}
          <TabsContent value="mine">
            {publications.length > 0 && !filteredMine.length && <p className="py-10 text-center text-sm text-[var(--muted)]">Nenhuma publicação com esses filtros.</p>}
            {filteredMine.length > 0 && (
              <section className="space-y-3.5">
                <div key={minePager.pagination.page} className={gridClass} style={gridStyle}>
                  {minePager.pageItems.map((t) => {
                    const [tone, label] = REVIEW_STATUS[t.status];
                    return (
                      <article
                        key={t.id}
                        className="flex h-full min-w-0 flex-col justify-between rounded-xl border max-sm:flex-row max-sm:items-center border-[var(--border)] bg-[var(--surface)] transition-colors hover:border-[var(--border-strong)] focus-within:border-[var(--accent)]"
                      >
                        <div className="flex min-w-0 flex-1 flex-col p-4 pb-3 max-sm:p-3">
                          <div className="flex items-start gap-3">
                            <ConnectorLogo
                              logoUrl={t.logoUrl}
                              name={t.name}
                              transport={t.transport}
                              size="md"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-1.5">
                                <h3 className="min-w-0 break-words text-base font-semibold leading-snug tracking-[-0.015em] text-[var(--title)]">
                                  {t.name}
                                </h3>
                                <div className="shrink-0">
                                  <StatusBadge tone={tone} label={label} />
                                </div>
                              </div>
                              <p className="code-block mt-0.5 truncate text-[11px] text-[var(--muted)]">
                                {t.packageRef ?? t.url}
                              </p>
                            </div>
                          </div>

                          <p className="mt-3 line-clamp-2 min-h-11 max-sm:hidden text-sm leading-[1.375rem] text-[var(--muted)]">
                            {t.reviewNote ? `Nota: ${t.reviewNote}` : t.description || 'Sem descrição.'}
                          </p>
                        </div>

                        <CardFooter className="flex-wrap justify-between gap-2 rounded-b-xl bg-transparent px-4 py-2.5 max-sm:shrink-0 max-sm:flex-nowrap max-sm:border-0 max-sm:bg-transparent max-sm:py-0 max-sm:pl-0 max-sm:pr-3 max-sm:[&>*:first-child]:hidden">
                          <span className="text-[11.5px] text-[var(--muted)]">Enviado em {formatDate(t.createdAt)}</span>
                          <Button size="sm" variant="outline" onClick={() => setDialog({ base: t })}>
                            Nova versão
                          </Button>
                        </CardFooter>
                      </article>
                    );
                  })}
                </div>

                <DataTablePagination {...minePager.pagination} />
              </section>
            )}
          </TabsContent>
          </div>
        </div>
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
    </MotionConfig>
  );
}
