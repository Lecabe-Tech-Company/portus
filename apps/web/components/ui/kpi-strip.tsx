import * as React from 'react';
import { cn } from '@/lib/utils';

export interface KpiItem {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: 'default' | 'positive' | 'warning' | 'danger';
}

/**
 * Faixa horizontal plana de KPIs separada por hairlines (sem cards individuais).
 * Aproveita toda a largura disponível com números tabulares.
 */
export function KpiStrip({ items, className }: { items: KpiItem[]; className?: string }) {
  const cols =
    items.length === 2
      ? 'sm:grid-cols-2'
      : items.length === 3
        ? 'sm:grid-cols-3'
        : 'sm:grid-cols-2 lg:grid-cols-4';
  return (
    <dl
      className={cn(
        'grid border-y border-[var(--border)] bg-[var(--surface)]/60 divide-y divide-[var(--border)] sm:divide-x sm:divide-y-0',
        cols,
        className,
      )}
    >
      {items.map((item) => (
        <div key={item.label} className="min-w-0 px-4 py-3.5 sm:px-5">
          <dt className="truncate text-[11.5px] font-medium uppercase tracking-[0.04em] text-[var(--muted)]">
            {item.label}
          </dt>
          <dd
            className={cn(
              'tabular mt-1 truncate text-[22px] font-semibold leading-7 tracking-[-0.02em] text-[var(--title)]',
              item.tone === 'positive' && 'text-[var(--positive)]',
              item.tone === 'warning' && 'text-[var(--warning)]',
              item.tone === 'danger' && 'text-[var(--danger)]',
            )}
          >
            {item.value}
          </dd>
          {item.hint && <p className="mt-1 truncate text-[12px] text-[var(--muted)]">{item.hint}</p>}
        </div>
      ))}
    </dl>
  );
}
