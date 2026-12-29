'use client';

import * as React from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { controlClasses } from '@/components/ui/input';
import { LoadMore } from '@/components/ui/load-more';
import { SearchField } from '@/components/ui/search-field';
import { RISK_LABEL, type Risk } from '@/lib/categorize';
import { useInfinite } from '@/lib/use-infinite';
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
  return <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-[12px] font-medium', RISK_CLASS[risk])}>{RISK_LABEL[risk]}</span>;
}

const groupLabel = (key: string) => key.split('\u0000').pop() ?? key;
const groupSection = (key: string) => (key.includes('\u0000') ? key.split('\u0000')[0] : undefined);

function triState(ids: string[], selected: Set<string>): boolean | 'indeterminate' {
  const n = ids.filter((id) => selected.has(id)).length;
  return n === 0 ? false : n === ids.length ? true : 'indeterminate';
}

/**
 * Seleção em massa agrupada: grupos à esquerda, itens do grupo em colunas à direita, busca em tudo.
 * Ocupa a altura do contêiner; só a coluna de itens rola, e a lista cresce ao rolar.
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
      const list = map.get(key);
      if (list) list.push(it);
      else map.set(key, [it]);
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
  const { visible: shown, hasMore, showMore, endRef } = useInfinite(visible, { size: 60, resetKey: `${active}|${q}` });
  const known = React.useMemo(() => new Set(items.map((i) => i.id)), [items]);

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
        <SearchField label={searchLabel} value={query} onChange={setQuery} className="min-w-[200px] flex-1 sm:max-w-sm" />
        <span className="text-[13px] tabular-nums text-[var(--muted)]" role="status">
          {selected.filter((id) => known.has(id)).length} de {items.length} {noun}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">{toolbar}</div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] gap-3 md:grid-rows-1 md:grid-cols-[minmax(180px,240px)_minmax(0,1fr)]">
        {/* Grupos: lista no desktop, seletor no celular. */}
        <label className="md:hidden">
          <span className="sr-only">Grupo</span>
          <select
            className={cn(controlClasses, 'h-10 px-2')}
            value={q ? '' : active}
            onChange={(e) => { setQuery(''); setActive(e.target.value); }}
          >
            {q && <option value="">Resultados da busca ({visible.length})</option>}
            {groups.map(([g, list]) => (
              <option key={g} value={g}>{groupSection(g) ? `${groupSection(g)} · ` : ''}{groupLabel(g)} ({list.filter((i) => sel.has(i.id)).length}/{list.length})</option>
            ))}
          </select>
        </label>
        <nav aria-label="Grupos" className="relative hidden min-h-0 overflow-y-auto rounded-[var(--radius-card)] bg-[var(--tile)] p-2 [scrollbar-width:thin] md:block">
          {groups.map(([g, list], index) => {
            const section = groupSection(g);
            const newSection = section && section !== groupSection(groups[index - 1]?.[0] ?? '');
            const ids = list.map((i) => i.id);
            const state = triState(ids, sel);
            const isActive = !q && g === active;
            return (
              <React.Fragment key={g}>
              {newSection && <p className="truncate px-2 pb-1 pt-2.5 text-[12px] font-semibold text-[var(--muted)]" title={section}>{section}</p>}
              <div className={cn('flex items-center gap-2 rounded-md px-2 py-1.5', isActive ? 'bg-[var(--selected)] text-[var(--on-selected)]' : 'hover:bg-[var(--surface-hover)]')}>
                <Checkbox checked={state} aria-label={`Selecionar grupo ${groupLabel(g)}`} onCheckedChange={(v) => setMany(ids, v === true)} />
                <button
                  type="button"
                  aria-current={isActive ? 'true' : undefined}
                  onClick={() => { setQuery(''); setActive(g); }}
                  className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left text-[13px]"
                >
                  <span className="truncate font-medium">{groupLabel(g)}</span>
                  <span className="shrink-0 tabular-nums text-[12px]">{ids.filter((id) => sel.has(id)).length}/{ids.length}</span>
                </button>
              </div>
              </React.Fragment>
            );
          })}
        </nav>

        <section aria-label={q ? 'Resultados da busca' : `Itens do grupo ${groupLabel(active)}`} className="relative flex min-h-0 flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-2 pb-2">
            <span className="truncate text-[13px] font-semibold text-[var(--title)]">{q ? `Busca: ${visible.length} resultado(s)` : `${groupSection(active) ? groupSection(active) + ' · ' : ''}${groupLabel(active)}`}</span>
            {visible.length > 0 && (
              <Button type="button" variant="ghost" size="sm" className="text-[var(--accent-strong)]" onClick={() => setMany(visibleIds, triState(visibleIds, sel) !== true)}>
                {triState(visibleIds, sel) === true ? 'Desmarcar estes' : `Marcar estes (${visible.length})`}
              </Button>
            )}
          </div>
          {visible.length === 0 ? (
            <p className="p-4 text-[13px] text-[var(--muted)]" role="status">Nenhum resultado para “{query}”.</p>
          ) : (
            <ul className="relative grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(min(240px,100%),1fr))] gap-x-3 overflow-y-auto pt-1 [scrollbar-width:thin]">
              {shown.map((it) => (
                <li key={it.id}>
                  <label className="flex min-h-10 items-center gap-2 rounded-md px-2 py-1 hover:bg-[var(--surface-hover)]" title={it.description || it.label}>
                    <Checkbox checked={sel.has(it.id)} onCheckedChange={(v) => setMany([it.id], v === true)} />
                    <span className={cn('min-w-0 flex-1 [overflow-wrap:anywhere] text-[13px] leading-tight text-[var(--title)]', it.mono && 'code-block text-[12.5px]')}>{it.label}</span>
                    {it.tag}
                    {it.risk && <RiskBadge risk={it.risk} />}
                  </label>
                </li>
              ))}
              {hasMore && <li className="col-span-full"><LoadMore ref={endRef} onClick={showMore} /></li>}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
