'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, KeyRound, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { SkeletonRows } from '@/components/ui/skeleton';
import { api, errorMessage } from '@/lib/api';
import { formatDate, relativeTime, useApi, useFitCount } from '@/lib/hooks';
import type { Grant } from '@/lib/types';
import { cn } from '@/lib/utils';

const nf = new Intl.NumberFormat('pt-BR');
const ROW_HEIGHT = 64;

type Health = 'revoked' | 'expired' | 'attention' | 'empty' | 'ok';
type Filter = 'all' | 'attention' | 'expiring' | 'empty' | 'revoked';

const HEALTH: Record<Health, { label: string; dot: string; badge: 'neutral' | 'destructive' | 'warning' | 'positive' }> = {
  revoked: { label: 'Revogada', dot: 'bg-[var(--muted)]', badge: 'neutral' },
  expired: { label: 'Expirada', dot: 'bg-[var(--danger)]', badge: 'destructive' },
  attention: { label: 'Atenção', dot: 'bg-[var(--warning)]', badge: 'warning' },
  empty: { label: 'Sem acesso', dot: 'bg-[var(--warning)]', badge: 'warning' },
  ok: { label: 'Saudável', dot: 'bg-[var(--positive)]', badge: 'positive' },
};

function health(g: Grant): Health {
  if (g.revokedAt) return 'revoked';
  if (g.expiresAt && new Date(g.expiresAt).getTime() < Date.now()) return 'expired';
  if (!g.installations.length && !g.skillIds?.length && !g.allowAdminTools) return 'empty';
  // UX-01: um conector liberado com erro ou desconectado afeta o agente; não é "saudável".
  if (g.installations.some((i) => i.status === 'error' || i.status === 'needs_auth')) return 'attention';
  return 'ok';
}

const expiringSoon = (g: Grant) => !g.revokedAt && Boolean(g.expiresAt) && new Date(g.expiresAt!).getTime() - Date.now() < 30 * 86400_000 && new Date(g.expiresAt!).getTime() > Date.now();

/** Acesso resumido: tools liberadas sobre o total, somando os conectores. */
function access(g: Grant) {
  let on = 0, total = 0;
  for (const i of g.installations) {
    const t = i.toolCount ?? 0;
    const e = i.endpointCount ?? 0;
    total += t + e;
    on += (i.allowedTools == null ? t : i.allowedTools.length) + (i.allowedEndpoints == null ? e : i.allowedEndpoints.length);
  }
  return { on, total };
}

function AccessBar({ on, total }: { on: number; total: number }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="h-1.5 w-20 shrink-0 overflow-hidden rounded-full bg-[var(--surface-muted)]" aria-hidden="true">
        <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${total ? (on / total) * 100 : 0}%` }} />
      </span>
      <span className="shrink-0 tabular-nums text-[11.5px] text-[var(--muted)]">{on}/{total} tools</span>
    </span>
  );
}

export default function CredentialsPage() {
  const grants = useApi<Grant[]>('/grants');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const perPage = useFitCount(listRef, ROW_HEIGHT, { reserve: 40 }) ?? 8;

  async function revoke(g: Grant) {
    const ok = await confirmAction({
      title: `Revogar ${g.name}?`,
      description: 'O Plugway passa a recusar esta credencial. Arquivos de skills já baixados permanecem nos projetos. A revogação é definitiva.',
      destructive: true,
      confirmLabel: 'Revogar',
    });
    if (!ok) return;
    try {
      await api.del(`/grants/${g.id}`);
      toast.success('Credencial revogada.');
      await grants.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const all = useMemo(() => grants.data ?? [], [grants.data]);
  const counts = useMemo(() => ({
    all: all.filter((g) => !g.revokedAt).length,
    attention: all.filter((g) => ['attention', 'expired'].includes(health(g))).length,
    expiring: all.filter(expiringSoon).length,
    empty: all.filter((g) => health(g) === 'empty').length,
    revoked: all.filter((g) => g.revokedAt).length,
  }), [all]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return all.filter((g) => {
      const h = health(g);
      if (filter === 'all' && h === 'revoked') return false;
      if (filter === 'attention' && !['attention', 'expired'].includes(h)) return false;
      if (filter === 'expiring' && !expiringSoon(g)) return false;
      if (filter === 'empty' && h !== 'empty') return false;
      if (filter === 'revoked' && h !== 'revoked') return false;
      return !term || `${g.name} ${g.tokenPrefix} ${g.clientName ?? ''} ${g.installations.map((i) => `${i.slug} ${i.name}`).join(' ')}`.toLowerCase().includes(term);
    });
  }, [all, filter, q]);

  useEffect(() => setPage(0), [q, filter, perPage]);
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const current = Math.min(page, pages - 1);
  const visible = rows.slice(current * perPage, (current + 1) * perPage);
  const selected = rows.find((g) => g.id === selectedId) ?? visible[0] ?? null;

  const chips: { id: Filter; label: string; n: number }[] = [
    { id: 'all', label: 'Ativas', n: counts.all },
    { id: 'attention', label: 'Atenção', n: counts.attention },
    { id: 'expiring', label: 'Expiram em 30 dias', n: counts.expiring },
    { id: 'empty', label: 'Sem acesso', n: counts.empty },
    { id: 'revoked', label: 'Revogadas', n: counts.revoked },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Credenciais" description="Tokens e conexões OAuth que dão aos agentes acesso a conectores, APIs e skills.">
        <Button asChild>
          <Link href="/credentials/new">
            <Plus className="h-3.5 w-3.5" /> Nova credencial
          </Link>
        </Button>
      </PageHeader>

      {grants.error && <ErrorState message={grants.error} onRetry={grants.reload} />}
      {grants.loading && <SkeletonRows count={8} rowHeight={ROW_HEIGHT} />}

      {grants.data && all.length === 0 && (
        <EmptyState
          icon={KeyRound}
          title="Nenhuma credencial cadastrada"
          description="Crie sua primeira credencial para liberar conectores, APIs e skills para um agente."
          action={<Button asChild><Link href="/credentials/new"><Plus /> Nova credencial</Link></Button>}
        />
      )}

      {grants.data && all.length > 0 && (
        <div className="flex min-h-0 flex-1 flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--placeholder)]" aria-hidden="true" />
              <Input type="search" aria-label="Buscar credencial" placeholder="Buscar por nome, prefixo ou conector…" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrar credenciais">
              {chips.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={filter === c.id}
                  onClick={() => setFilter(c.id)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-[12.5px] font-medium',
                    filter === c.id ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--accent)]',
                  )}
                >
                  {c.label} <span className="tabular-nums opacity-80">{c.n}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]">
            {/* Lista com altura fixa por linha; pagina pela altura da tela. */}
            <div ref={listRef} className="flex min-h-0 flex-col rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)]">
              {rows.length === 0 ? (
                <div className="grid flex-1 place-items-center p-6 text-center text-[13px] text-[var(--muted)]">
                  <div>
                    <p>Nenhuma credencial com esses filtros.</p>
                    <Button variant="link" className="mt-1" onClick={() => { setQ(''); setFilter('all'); }}>Limpar filtros</Button>
                  </div>
                </div>
              ) : (
                <ul className="relative min-h-0 flex-1 divide-y divide-[var(--border)] overflow-y-auto">
                  {visible.map((g) => {
                    const h = health(g);
                    const a = access(g);
                    const isSel = selected?.id === g.id;
                    return (
                      <li key={g.id} style={{ height: ROW_HEIGHT }}>
                        <button
                          type="button"
                          onClick={() => setSelectedId(g.id)}
                          aria-current={isSel ? 'true' : undefined}
                          className={cn('flex h-full w-full items-center gap-3 px-3 text-left max-lg:hidden', isSel ? 'bg-[var(--surface-warm)]' : 'hover:bg-[var(--surface-muted)]')}
                        >
                          <RowContent g={g} h={h} a={a} />
                        </button>
                        {/* Celular: a linha leva direto à edição. */}
                        <Link href={`/credentials/${g.id}`} className="flex h-full w-full items-center gap-3 px-3 hover:bg-[var(--surface-muted)] lg:hidden">
                          <RowContent g={g} h={h} a={a} />
                          <ChevronRight className="size-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
              {pages > 1 && (
                <div className="flex h-10 shrink-0 items-center justify-between border-t border-[var(--border)] px-3 text-[12.5px] text-[var(--muted)]">
                  <span className="tabular-nums">{current * perPage + 1}–{Math.min(rows.length, (current + 1) * perPage)} de {rows.length}</span>
                  <span className="flex items-center gap-1">
                    <IconButton size="sm" aria-label="Página anterior" disabled={current === 0} onClick={() => setPage(current - 1)}><ChevronLeft /></IconButton>
                    <span className="tabular-nums">{current + 1}/{pages}</span>
                    <IconButton size="sm" aria-label="Próxima página" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}><ChevronRight /></IconButton>
                  </span>
                </div>
              )}
            </div>

            {/* Detalhe da credencial selecionada (desktop). */}
            <aside aria-label="Detalhe da credencial" className="hidden min-h-0 flex-col overflow-hidden rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] lg:flex">
              {selected ? <Detail g={selected} onRevoke={() => revoke(selected)} /> : <p className="p-4 text-[13px] text-[var(--muted)]">Selecione uma credencial.</p>}
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}

function RowContent({ g, h, a }: { g: Grant; h: Health; a: { on: number; total: number } }) {
  return (
    <>
      <span className={cn('size-2 shrink-0 rounded-full', HEALTH[h].dot)} title={HEALTH[h].label} />
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className={cn('truncate text-[13.5px] font-semibold text-[var(--title)]', g.revokedAt && 'line-through')}>{g.name}</span>
          <Badge variant={g.type === 'oauth' ? 'info' : 'outline'} className="shrink-0">{g.type === 'oauth' ? 'OAuth' : 'Token'}</Badge>
          {h !== 'ok' && <Badge variant={HEALTH[h].badge} className="shrink-0">{HEALTH[h].label}</Badge>}
          <span className="ml-auto hidden shrink-0 sm:block"><AccessBar {...a} /></span>
        </span>
        <span className="flex min-w-0 items-center gap-3 truncate text-[12px] text-[var(--muted)]">
          <span className="code-block text-[11.5px]">{g.tokenPrefix}…</span>
          <span>{g.installations.length} conector(es) · {g.skillIds?.length ?? 0} skills</span>
          <span className="hidden md:inline">{g.expiresAt ? `expira ${formatDate(g.expiresAt, false)}` : 'sem expiração'}</span>
          <span className="hidden xl:inline">{nf.format(g.calls30d ?? 0)} chamadas (30d) · usada {relativeTime(g.lastUsedAt)}</span>
        </span>
      </span>
    </>
  );
}

function Detail({ g, onRevoke }: { g: Grant; onRevoke: () => void }) {
  const h = health(g);
  return (
    <>
      <div className="grid gap-2 border-b border-[var(--border)] p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold text-[var(--title)]">{g.name}</p>
            <p className="code-block text-[12px] text-[var(--muted)]">{g.type === 'oauth' ? `OAuth${g.clientName ? ` · ${g.clientName}` : ''}` : `Token ${g.tokenPrefix}…`}</p>
          </div>
          <Badge variant={HEALTH[h].badge}>{HEALTH[h].label}</Badge>
        </div>
        <dl className="grid grid-cols-3 gap-2 text-[12px]">
          <div><dt className="text-[var(--muted)]">Chamadas 30d</dt><dd className="tabular-nums font-semibold text-[var(--title)]">{nf.format(g.calls30d ?? 0)}</dd></div>
          <div><dt className="text-[var(--muted)]">Último uso</dt><dd className="font-semibold text-[var(--title)]">{relativeTime(g.lastUsedAt)}</dd></div>
          <div><dt className="text-[var(--muted)]">Expira</dt><dd className="font-semibold text-[var(--title)]">{g.expiresAt ? formatDate(g.expiresAt, false) : 'Nunca'}</dd></div>
        </dl>
        {!g.revokedAt && (
          <div className="flex gap-2">
            <Button asChild size="sm" className="flex-1"><Link href={`/credentials/${g.id}`}><Pencil className="size-3.5" /> Editar acesso</Link></Button>
            <Button size="sm" variant="outline" className="hover:border-[var(--danger)] hover:text-[var(--danger)]" onClick={onRevoke}><Trash2 className="size-3.5" /> Revogar</Button>
          </div>
        )}
      </div>
      <div className="relative min-h-0 flex-1 overflow-y-auto p-4">
        <p className="mb-2 text-[12.5px] font-semibold text-[var(--title)]">Acesso por conector</p>
        {g.installations.length === 0 ? (
          <p className="text-[12.5px] text-[var(--muted)]">{g.allowAdminTools ? 'Somente administração do Plugway.' : 'Nenhum conector liberado.'}</p>
        ) : (
          <ul className="grid gap-2">
            {g.installations.map((i) => {
              const t = (i.toolCount ?? 0) + (i.endpointCount ?? 0);
              const on = (i.allowedTools == null ? i.toolCount ?? 0 : i.allowedTools.length) + (i.allowedEndpoints == null ? i.endpointCount ?? 0 : i.allowedEndpoints.length);
              const broken = i.status === 'error' || i.status === 'needs_auth';
              return (
                <li key={i.id} className="grid gap-1">
                  <span className="flex items-center justify-between gap-2 text-[12.5px]">
                    <span className="flex min-w-0 items-center gap-1.5 truncate font-medium text-[var(--title)]">
                      {i.name}
                      {broken && <Link href={`/installations/${i.id}`} className="shrink-0 text-[11.5px] font-medium text-[var(--danger)] underline">{i.status === 'needs_auth' ? 'reconectar' : 'com erro'}</Link>}
                    </span>
                    <span className="shrink-0 tabular-nums text-[11.5px] text-[var(--muted)]">{on}/{t}</span>
                  </span>
                  <span className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-muted)]" aria-hidden="true">
                    <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${t ? (on / t) * 100 : 0}%` }} />
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-4 text-[12.5px] text-[var(--muted)]">{g.skillIds?.length ?? 0} skills liberadas{g.allowAdminTools ? ' · administração do Plugway ativa' : ''}.</p>
      </div>
    </>
  );
}
