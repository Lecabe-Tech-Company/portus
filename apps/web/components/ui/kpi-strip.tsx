import * as React from 'react';
import { cn } from '@/lib/utils';

export interface KpiItem {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: 'default' | 'positive' | 'warning' | 'danger';
}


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
        'grid grid-cols-2 gap-2.5',
        cols,
        className,
      )}
    >
      {items.map((item) => (
        <div key={item.label} className="min-w-0 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] px-3 py-3 sm:px-4">
          <dt className="text-xs font-medium text-[var(--muted)]">
            {item.label}
          </dt>
          <dd
            className={cn(
              'tabular mt-1 break-words text-[22px] font-semibold leading-7 tracking-[-0.02em] text-[var(--title)]',
              item.tone === 'positive' && 'text-[var(--positive)]',
              item.tone === 'warning' && 'text-[var(--warning)]',
              item.tone === 'danger' && 'text-[var(--danger)]',
            )}
          >
            {item.value}
          </dd>
          {item.hint && <dd className="mt-1 break-words text-[12px] text-[var(--muted)]">{item.hint}</dd>}
        </div>
      ))}
    </dl>
  );
}
