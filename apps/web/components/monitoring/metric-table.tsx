'use client';

import { useState, type ReactNode } from 'react';
import { ArrowDown } from 'lucide-react';
import { LoadMore } from '@/components/ui/load-more';
import { SearchSelect } from '@/components/ui/search-select';
import { useInfinite } from '@/lib/use-infinite';
import { cn } from '@/lib/utils';

export interface MetricColumn<T> {
  id: string;
  label: string;
  /** O que o número quer dizer, para quem passa o ponteiro ou usa leitor de tela. */
  title: string;
  value: (row: T) => number;
  render: (row: T) => ReactNode;
}

const head = 'sticky top-0 z-[1] h-8 bg-[var(--background)] pr-4 text-[13px] font-[475] text-[var(--muted)]';

/** Tabela ordenável de números. No celular mostra só a coluna escolhida, e a escolha é feita no seletor. */
export function MetricTable<T extends { id: string; name: ReactNode }>({ rows, columns, label, empty, resetKey }: {
  rows: T[];
  columns: MetricColumn<T>[];
  label: string;
  empty: string;
  resetKey: string;
}) {
  const [sortId, setSortId] = useState(columns[0].id);
  const sort = columns.find((column) => column.id === sortId) ?? columns[0];
  const sorted = [...rows].sort((a, b) => sort.value(b) - sort.value(a));
  const peak = Math.max(1, ...rows.map(sort.value));
  const { visible, hasMore, showMore, endRef } = useInfinite(sorted, { resetKey: `${resetKey}|${sort.id}` });
  if (!rows.length) return <p className="py-10 text-center text-[13px] text-[var(--muted)]" role="status">{empty}</p>;

  return (
    <div className="lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pb-6 lg:[mask-image:linear-gradient(to_bottom,#000_calc(100%-24px),transparent)] lg:[scrollbar-width:thin]">
      <SearchSelect aria-label="Ordenar por" value={sort.id} onValueChange={setSortId} className="mb-2 w-full lg:hidden">
        {columns.map((column) => <option key={column.id} value={column.id}>{column.label}</option>)}
      </SearchSelect>
      <table className="w-full border-separate border-spacing-0 text-[13px]" aria-label={label}>
        <thead>
          <tr>
            <th scope="col" className={cn(head, 'text-left')}>Nome</th>
            {columns.map((column) => {
              const active = column.id === sort.id;
              return (
                <th key={column.id} scope="col" title={column.title} aria-sort={active ? 'descending' : 'none'} className={cn(head, 'text-right', !active && 'max-lg:hidden')}>
                  <button type="button" onClick={() => setSortId(column.id)} className={cn('min-h-0! inline-flex items-center gap-1 whitespace-nowrap rounded hover:text-[var(--title)]', active && 'text-[var(--title)]')}>
                    {active && <ArrowDown className="size-3" aria-hidden="true" />}
                    {column.label}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {visible.map((row) => (
            <tr key={row.id} className="hover:bg-[var(--surface-hover)]">
              <td className="min-w-48 border-t border-[var(--border)] py-2 pr-6 text-[var(--title)] max-lg:min-w-0">
                {row.name}
                <span className="mt-1 block h-1 overflow-hidden rounded-full bg-[var(--chart-grid)]" aria-hidden="true">
                  <span className="block h-full bg-[var(--chart-success)]" style={{ width: `${(100 * sort.value(row)) / peak}%` }} />
                </span>
              </td>
              {columns.map((column) => (
                <td key={column.id} className={cn('whitespace-nowrap border-t border-[var(--border)] py-2 pr-4 text-right tabular-nums', column.id === sort.id ? 'font-semibold text-[var(--title)]' : 'max-lg:hidden')}>
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {hasMore && <LoadMore ref={endRef} onClick={showMore} />}
    </div>
  );
}
