'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Breakable } from '@/components/breakable';
import { Button } from '@/components/ui/button';
import { LoadMore } from '@/components/ui/load-more';
import { Segment } from '@/components/ui/segment';
import { Switch } from '@/components/ui/switch';
import { plural, type AccessItem, type Words } from '@/lib/grant-access';
import { useInfinite } from '@/lib/use-infinite';
import { cn } from '@/lib/utils';

type View = 'all' | 'on' | 'off';
type Row = { kind: 'item'; item: AccessItem; nested: boolean } | { kind: 'group'; name: string; items: AccessItem[]; shown: number };

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * Lista com uma chave por item, agrupada quando os itens têm grupo (API do endpoint, pacote da Skill).
 * Serve às ferramentas de um conector, aos endpoints e às Skills.
 */
export function AccessChecklist({ items, allowed, onChange, words, query, heading, tools, fill = false }: {
  items: AccessItem[];
  allowed: ReadonlySet<string>;
  /** `text` descreve a mudança para o aviso com desfazer. */
  onChange: (ids: string[], text: string) => void;
  words: Words;
  query: string;
  heading?: ReactNode;
  /** Ações extras entre o total e a ação em massa. */
  tools?: ReactNode;
  /** Ocupa a altura da coluna e rola só a lista. */
  fill?: boolean;
}) {
  const [view, setView] = useState<View>('all');
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const term = plain(query.trim());

  const shown = useMemo(
    () => items.filter((item) => (view === 'all' || (view === 'on') === allowed.has(item.id)) && (!term || plain(`${item.name} ${item.description ?? ''} ${item.group ?? ''}`).includes(term))),
    [items, allowed, view, term],
  );
  const rows = useMemo(() => toRows(items, shown, term ? new Set() : closed), [items, shown, closed, term]);
  const { visible, hasMore, showMore, endRef } = useInfinite(rows, { resetKey: `${view}|${term}` });

  const total = items.reduce((sum, item) => sum + Number(allowed.has(item.id)), 0);
  const filtered = shown.length !== items.length;
  const target = filtered ? shown : items;
  const targetOn = target.length > 0 && target.every((item) => allowed.has(item.id));

  function set(targets: AccessItem[], on: boolean, label?: string) {
    const next = new Set(allowed);
    for (const item of targets) next[on ? 'add' : 'delete'](item.id);
    // Sem nenhum item conhecido ligado, some também o que o conector já não oferece.
    const ids = items.some((item) => next.has(item.id)) ? [...next] : [];
    onChange(ids, `${label ?? plural(targets.length, words.one, words.many)}: ${on ? 'acesso liberado' : 'acesso bloqueado'}.`);
  }

  return (
    <div className={cn('flex min-w-0 flex-col', fill && 'min-h-0 flex-1')}>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        {heading}
        <Segment label="Mostrar" value={view} onChange={setView} className="bg-[var(--segment,var(--surface-muted))]"
          options={[{ value: 'all', label: 'Tudo' }, { value: 'on', label: capital(words.allowed) }, { value: 'off', label: capital(words.blocked) }]} />
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 py-3 text-[13px]">
        <span role="status" className="tabular mr-auto font-semibold text-[var(--title)]">{total} de {items.length} {words.allowed}</span>
        {tools}
        <Button type="button" variant="outline" disabled={!target.length} onClick={() => set(target, !targetOn)}>
          {targetOn ? 'Bloquear' : 'Liberar'} {filtered ? `estes resultados (${target.length})` : 'tudo'}
        </Button>
      </div>
      <ul className={cn('min-w-0', fill && 'min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]')}>
        <AnimatePresence initial={false}>
          {visible.map((row) => (
            <motion.li key={row.kind === 'group' ? `grupo:${row.name}` : row.item.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.16 }} className="overflow-hidden border-t border-[var(--line,var(--border))]">
              {row.kind === 'group' ? (
                <GroupRow row={row} allowed={allowed} words={words} open={Boolean(term) || !closed.has(row.name)}
                  onFold={() => setClosed((current) => toggled(current, row.name))} onSet={(on) => set(row.items, on, row.name)} />
              ) : (
                <ItemRow item={row.item} nested={row.nested} on={allowed.has(row.item.id)} onSet={(on) => set([row.item], on, row.item.name)} />
              )}
            </motion.li>
          ))}
        </AnimatePresence>
        {hasMore && <li><LoadMore ref={endRef} onClick={showMore} /></li>}
        {!shown.length && (
          <li className="px-3 py-8 text-center text-[13px] text-[var(--muted)]" role="status">
            {term ? `Nada encontrado para “${query.trim()}”.` : 'Nada nesta lista.'}
          </li>
        )}
      </ul>
    </div>
  );
}

function toggled(current: ReadonlySet<string>, value: string) {
  const next = new Set(current);
  if (!next.delete(value)) next.add(value);
  return next;
}

/** Itens soltos primeiro, depois cada grupo com os seus. O grupo conta todos os itens, não só os filtrados. O(n). */
function toRows(items: AccessItem[], shown: AccessItem[], closed: ReadonlySet<string>): Row[] {
  const all = new Map<string, AccessItem[]>();
  for (const item of items) if (item.group) (all.get(item.group) ?? all.set(item.group, []).get(item.group)!).push(item);
  const loose: Row[] = [];
  const groups = new Map<string, AccessItem[]>();
  for (const item of shown) {
    if (!item.group) loose.push({ kind: 'item', item, nested: false });
    else (groups.get(item.group) ?? groups.set(item.group, []).get(item.group)!).push(item);
  }
  return [...loose, ...[...groups].flatMap(([name, list]): Row[] => [
    { kind: 'group', name, items: all.get(name)!, shown: list.length },
    ...(closed.has(name) ? [] : list.map((item): Row => ({ kind: 'item', item, nested: true }))),
  ])];
}

function GroupRow({ row, allowed, words, open, onFold, onSet }: {
  row: Extract<Row, { kind: 'group' }>;
  allowed: ReadonlySet<string>;
  words: Words;
  open: boolean;
  onFold: () => void;
  onSet: (on: boolean) => void;
}) {
  const on = row.items.reduce((sum, item) => sum + Number(allowed.has(item.id)), 0);
  return (
    <div className="flex items-center gap-4 pr-3">
      <button type="button" aria-expanded={open} onClick={onFold} className="flex min-h-12 min-w-0 flex-1 items-center gap-2 px-3 text-left text-[13px] focus-visible:-outline-offset-2">
        <ChevronRight className={cn('size-4 shrink-0 text-[var(--muted)] transition-transform', open && 'rotate-90')} aria-hidden="true" />
        <span className="min-w-0 text-[14px] font-semibold text-[var(--title)] [overflow-wrap:anywhere]">{row.name}</span>
        <span className="tabular shrink-0 text-[var(--muted)]">{on} de {row.items.length}<span className="max-sm:sr-only"> {row.items.length === 1 ? words.one : words.many}</span></span>
      </button>
      <Switch aria-label={`Tudo de ${row.name}`} checked={on === 0 ? false : on === row.items.length ? true : 'mixed'} onCheckedChange={onSet} />
    </div>
  );
}

function ItemRow({ item, nested, on, onSet }: { item: AccessItem; nested: boolean; on: boolean; onSet: (on: boolean) => void }) {
  return (
    <div className={cn('flex min-h-14 items-center gap-3 py-2 pr-3', nested ? 'pl-9' : 'pl-3')}>
      <span className="min-w-0 flex-1 text-[13px]">
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          {item.method && <span className="font-mono text-[12px] text-[var(--muted)]">{item.method}</span>}
          <span className={cn('min-w-0 text-[var(--title)] [overflow-wrap:anywhere]', item.mono ? 'font-mono' : 'font-[475]')}><Breakable text={item.name} /></span>
          {item.note && <span className="text-[12px] text-[var(--muted)]">{item.note}</span>}
        </span>
        {item.description && <span className="line-clamp-2 text-[var(--muted)] [overflow-wrap:anywhere]" title={item.description}><Breakable text={item.description} /></span>}
      </span>
      <Switch aria-label={item.label ?? item.name} checked={on} onCheckedChange={onSet} />
    </div>
  );
}
