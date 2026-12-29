'use client';

import * as React from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { IconButton } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useFitCount } from '@/lib/hooks';
import { RISK_LABEL, type Risk } from '@/lib/categorize';
import { cn } from '@/lib/utils';

export interface PickItem {
  id: string;
  label: string;
  description?: string;
  group: string;
  /** Seção acima do grupo na lista (ex.: pacote de skills). */
  section?: string;
  risk?: Risk;
  /** Texto curto à direita do nome (ex.: método HTTP, pacote). */
  tag?: React.ReactNode;
  mono?: boolean;
}

const RISK_CLASS: Record<Risk, string> = {
  read: 'bg-[var(--surface-muted)] text-[var(--muted)]',
  write: 'bg-[var(--warning-soft)] text-[var(--warning)]',
  delete: 'bg-[var(--danger-soft)] text-[var(--danger)]',
};

export function RiskBadge({ risk }: { risk: Risk }) {
  return <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-medium', RISK_CLASS[risk])}>{RISK_LABEL[risk]}</span>;
}

const groupLabel = (key: string) => key.split('\u0000').pop() ?? key;
const groupSection = (key: string) => (key.includes('\u0000') ? key.split('\u0000')[0] : undefined);

function triState(ids: string[], selected: Set<string>): boolean | 'indeterminate' {
  const n = ids.filter((id) => selected.has(id)).length;
  return n === 0 ? false : n === ids.length ? true : 'indeterminate';
}

/**
 * UX-01: seleção em massa agrupada, sem paginação e sem scroll de página.
 * Grupos à esquerda (tri-estado, x/y), itens do grupo ativo em colunas à direita, busca global.
 * Ocupa a altura do contêiner (flex-1 / min-h-0); só a coluna de itens rola se um grupo for maior que a tela.
 */
export function GroupedPicker({
  items,
  selected,
  onChange,
  toolbar,
  noun = 'itens',
  searchLabel = 'Buscar',
  emptyText = 'Nada para selecionar.',
  className,
}: {
  items: PickItem[];
  selected: string[];
  onChange: (ids: string[]) => void;
  /** Ações extras (ex.: atalhos "Só leitura", "Tudo", "Nada"). */
  toolbar?: React.ReactNode;
  noun?: string;
  searchLabel?: string;
  emptyText?: string;
  className?: string;
}) {
  const [query, setQuery] = React.useState('');
  const groups = React.useMemo(() => {
    // Chave interna inclui a seção: o mesmo nome de grupo pode existir em seções diferentes.
    const map = new Map<string, PickItem[]>();
    for (const it of items) {
      const key = it.section ? `${it.section}\u0000${it.group}` : it.group;
      map.set(key, [...(map.get(key) ?? []), it]);
    }
    return [...map];
  }, [items]);
  const [active, setActive] = React.useState<string>(() => groups[0]?.[0] ?? '');
  React.useEffect(() => {
    if (!groups.some(([g]) => g === active)) setActive(groups[0]?.[0] ?? '');
  }, [groups, active]);

  const sel = React.useMemo(() => new Set(selected), [selected]);
  const q = query.trim().toLocaleLowerCase('pt-BR');
  const matches = (it: PickItem) => !q || `${it.label} ${it.description ?? ''} ${it.group} ${it.section ?? ''}`.toLocaleLowerCase('pt-BR').includes(q);
  const visible = q ? items.filter(matches) : (groups.find(([g]) => g === active)?.[1] ?? []);
  const visibleIds = visible.map((i) => i.id);
  const listRef = React.useRef<HTMLUListElement>(null);
  const perPage = useFitCount(listRef, 40, { reserve: 16, min: 2, minColumnWidth: 240, columnGap: 12, padX: 16 }) ?? 24;
  const [pageState, setPageState] = React.useState({ key: '', page: 0 });
  const pageKey = `${active}|${q}`;
  const pages = Math.max(1, Math.ceil(visible.length / perPage));
  const page = pageState.key === pageKey ? Math.min(pageState.page, pages - 1) : 0;
  const setPage = (n: number) => setPageState({ key: pageKey, page: n });
  const pageItems = visible.slice(page * perPage, page * perPage + perPage);

  const setMany = (ids: string[], on: boolean) => {
    const next = new Set(sel);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    onChange([...next]);
  };

  if (!items.length) return <p className="text-[13px] text-[var(--muted)]">{emptyText}</p>;

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-3', className)}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--placeholder)]" aria-hidden="true" />
          <Input type="search" aria-label={searchLabel} placeholder={searchLabel} className="pl-8" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <span className="text-[12.5px] tabular-nums text-[var(--muted)]" role="status">
          {selected.filter((id) => items.some((i) => i.id === id)).length} de {items.length} {noun}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">{toolbar}</div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-3 md:grid-rows-1 md:grid-cols-[minmax(180px,240px)_minmax(0,1fr)]">
        {/* Grupos: lista no desktop, seletor no celular. */}
        <label className="md:hidden">
          <span className="sr-only">Grupo</span>
          <select
            className="h-10 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px]"
            value={q ? '' : active}
            onChange={(e) => { setQuery(''); setActive(e.target.value); }}
          >
            {q && <option value="">Resultados da busca ({visible.length})</option>}
            {groups.map(([g, list]) => (
              <option key={g} value={g}>{groupSection(g) ? `${groupSection(g)} · ` : ''}{groupLabel(g)} ({list.filter((i) => sel.has(i.id)).length}/{list.length})</option>
            ))}
          </select>
        </label>
        <nav aria-label="Grupos" className="relative hidden min-h-0 overflow-y-auto rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] p-1 md:block">
          {groups.map(([g, list], index) => {
            const section = groupSection(g);
            const newSection = section && section !== groupSection(groups[index - 1]?.[0] ?? '');
            const ids = list.map((i) => i.id);
            const state = triState(ids, sel);
            const isActive = !q && g === active;
            return (
              <React.Fragment key={g}>
              {newSection && <p className="truncate px-2 pb-1 pt-2.5 text-[11.5px] font-semibold text-[var(--muted)]" title={section}>{section}</p>}
              <div className={cn('flex items-center gap-2 rounded-md px-2 py-1.5', isActive ? 'bg-[var(--surface-warm)]' : 'hover:bg-[var(--surface-muted)]')}>
                <Checkbox checked={state} aria-label={`Selecionar grupo ${groupLabel(g)}`} onCheckedChange={(v) => setMany(ids, v === true)} />
                <button
                  type="button"
                  aria-current={isActive ? 'true' : undefined}
                  onClick={() => { setQuery(''); setActive(g); }}
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left text-[13px] text-[var(--title)]"
                >
                  <span className="truncate font-medium">{groupLabel(g)}</span>
                  <span className="shrink-0 tabular-nums text-[11.5px] text-[var(--muted)]">{ids.filter((id) => sel.has(id)).length}/{ids.length}</span>
                </button>
              </div>
              </React.Fragment>
            );
          })}
        </nav>

        <section aria-label={q ? 'Resultados da busca' : `Itens do grupo ${groupLabel(active)}`} className="relative flex min-h-0 flex-col rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)]">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
            <span className="truncate text-[13px] font-semibold text-[var(--title)]">{q ? `Busca: ${visible.length} resultado(s)` : `${groupSection(active) ? groupSection(active) + ' · ' : ''}${groupLabel(active)}`}</span>
            {pages > 1 && (
              <span className="ml-auto flex shrink-0 items-center gap-0.5 text-[12px] tabular-nums text-[var(--muted)]">
                <IconButton size="sm" type="button" aria-label="Página anterior" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft /></IconButton>
                {page + 1}/{pages}
                <IconButton size="sm" type="button" aria-label="Próxima página" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}><ChevronRight /></IconButton>
              </span>
            )}
            {visible.length > 0 && (
              <button
                type="button"
                className="shrink-0 rounded px-2 py-1 text-[12px] font-medium text-[var(--accent-strong)] hover:bg-[var(--surface-muted)]"
                onClick={() => setMany(visibleIds, triState(visibleIds, sel) !== true)}
              >
                {triState(visibleIds, sel) === true ? 'Desmarcar estes' : `Marcar estes (${visible.length})`}
              </button>
            )}
          </div>
          {visible.length === 0 ? (
            <p className="p-4 text-[13px] text-[var(--muted)]" role="status">Nenhum resultado para “{query}”.</p>
          ) : (
            // UX-01: o grupo é paginado pelo que cabe (colunas × linhas); a rolagem interna fica só como rede de segurança.
            <ul ref={listRef} className="relative grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(min(240px,100%),1fr))] gap-x-3 overflow-y-auto p-2">
              {pageItems.map((it) => (
                <li key={it.id}>
                  <label className="flex min-h-10 items-center gap-2 rounded-md px-2 py-1 hover:bg-[var(--surface-muted)]" title={it.description || it.label}>
                    <Checkbox checked={sel.has(it.id)} onCheckedChange={(v) => setMany([it.id], v === true)} />
                    <span className={cn('min-w-0 flex-1 [overflow-wrap:anywhere] text-[13px] leading-tight text-[var(--title)]', it.mono && 'code-block text-[12.5px]')}>{it.label}</span>
                    {it.tag}
                    {it.risk && <RiskBadge risk={it.risk} />}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
