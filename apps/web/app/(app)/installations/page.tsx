'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { Globe, Package, Plug, Search, Webhook } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { INSTALLATION_STATUS_LABEL, InstallationStatusBadge } from '@/components/status';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { relativeTime, useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import type { InstallationStatus, InstallationSummary } from '@/lib/types';

/** Quantos cards entram por vez ao rolar. */
const PAGE = 24;
const FILTERS: (InstallationStatus | 'all')[] = ['all', 'ok', 'error', 'needs_auth', 'pending', 'disabled'];

function McpTile({ i }: { i: InstallationSummary }) {
  const builtin = i.transport === 'builtin';
  const Icon = builtin ? Webhook : i.transport === 'stdio' ? Package : Globe;
  const failing = Boolean(i.lastError) && i.status !== 'ok';
  return (
    <Link
      href={`/installations/${i.id}`}
      className="flex h-full flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-white p-4 transition-colors hover:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]"
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            'grid h-9 w-9 shrink-0 place-items-center rounded-lg',
            builtin ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]' : 'bg-[var(--surface-muted)] text-[var(--title)]',
          )}
        >
          <Icon className="h-4 w-4" aria-hidden="true" strokeWidth={1.75} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-medium text-[var(--title)]">{i.name}</span>
          <span className="code-block block truncate text-[11.5px] text-[var(--muted)]">{i.slug}</span>
        </span>
        <InstallationStatusBadge status={i.status} />
      </div>
      <p className={cn('line-clamp-2 min-h-10 text-[12.5px] leading-5', failing ? 'text-[var(--danger)]' : 'code-block break-all text-[var(--muted)]')}>
        {failing ? i.lastError : builtin ? 'Tool do Plugway · Endpoints REST' : (i.template?.packageRef ?? i.url)}
      </p>
      <p className="mt-auto flex items-center justify-between text-[12px] text-[var(--muted)]">
        <span className="tabular font-medium text-[var(--title)]">{i.toolCount} tools</span>
        <span>atualizado {relativeTime(i.toolsRefreshedAt)}</span>
      </p>
    </Link>
  );
}

export default function InstallationsPage() {
  const { data, error, loading, reload } = useApi<InstallationSummary[]>('/installations', { pollMs: 15000 });
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<InstallationStatus | 'all'>('all');
  const [shown, setShown] = useState(PAGE);
  const sentinel = useRef<HTMLDivElement>(null);

  // Retorno do callback OAuth com erro (o provedor recusou ou o state expirou).
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get('oauth') === 'error') {
      toast.error(`Não foi possível conectar: ${p.get('reason') ?? 'erro desconhecido'}`);
      window.history.replaceState(null, '', '/installations');
    }
  }, []);

  const counts = useMemo(() => {
    const c: Partial<Record<InstallationStatus, number>> = {};
    for (const i of data ?? []) c[i.status] = (c[i.status] ?? 0) + 1;
    return c;
  }, [data]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data ?? []).filter(
      (i) =>
        (status === 'all' || i.status === status) &&
        (!term || `${i.name} ${i.slug} ${i.template?.packageRef ?? ''} ${i.url ?? ''}`.toLowerCase().includes(term)),
    );
  }, [data, q, status]);

  useEffect(() => setShown(PAGE), [q, status]);

  // Infinite scroll: mais cards quando o fim da grade se aproxima da tela.
  const hasMore = shown < filtered.length;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) setShown((n) => n + PAGE);
    }, { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, shown]);

  return (
    <>
      <PageHeader
        title="Meus MCPs"
        description="Cada MCP instalado aparece para o agente pelo seu slug, dentro de list_mcp_tools."
        action={{ label: 'Instalar MCP', href: '/installations/new' }}
      />
      {error && <ErrorState message={error} onRetry={reload} />}
      {loading && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 6 }, (_, k) => (
            <Skeleton key={k} className="h-36" />
          ))}
        </div>
      )}
      {data && !data.length && (
        <EmptyState
          icon={Plug}
          title="Nenhum MCP ainda"
          description="Instale do catálogo ou conecte um MCP remoto por URL."
          action={
            <Button asChild>
              <Link href="/installations/new">Instalar o primeiro</Link>
            </Button>
          }
        />
      )}
      {data && data.length > 0 && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]" aria-hidden="true" />
              <Input type="search" aria-label="Buscar MCP" placeholder="Buscar por nome, slug ou pacote" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div role="radiogroup" aria-label="Filtrar por status" className="flex flex-wrap gap-1.5">
              {FILTERS.filter((f) => f === 'all' || counts[f]).map((f) => (
                <button
                  key={f}
                  type="button"
                  role="radio"
                  aria-checked={status === f}
                  onClick={() => setStatus(f)}
                  className={cn(
                    'h-8 rounded-full border px-3 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]',
                    status === f
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                      : 'border-[var(--border)] bg-white text-[var(--text)] hover:bg-[var(--surface-muted)]',
                  )}
                >
                  {f === 'all' ? 'Todos' : INSTALLATION_STATUS_LABEL[f]}{' '}
                  <span className="tabular text-[var(--muted)]">{f === 'all' ? data.length : counts[f]}</span>
                </button>
              ))}
            </div>
          </div>

          {filtered.length ? (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {filtered.slice(0, shown).map((i) => (
                <li key={i.id}>
                  <McpTile i={i} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-10 text-center text-[13px] text-[var(--muted)]">Nenhum MCP com esse filtro.</p>
          )}
          {hasMore && <div ref={sentinel} aria-hidden="true" className="h-10" />}
        </>
      )}
    </>
  );
}
