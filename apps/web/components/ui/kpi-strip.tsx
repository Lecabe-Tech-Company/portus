import * as React from 'react';
import { cn } from '@/lib/utils';

export interface KpiItem {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: 'default' | 'positive' | 'warning' | 'danger';
}

/** Números abertos na página, separados por uma linha fina, sem caixa. */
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
        'grid grid-cols-2 gap-x-6 gap-y-4',
        cols,
        className,
      )}
    >
      {items.map((item) => (
        <div key={item.label} className="min-w-0 border-t border-[var(--border-field)] pt-2">
          <dt className="text-[13px] font-[475] leading-5 text-[var(--muted)]">
            {item.label}
          </dt>
          <dd
            className={cn(
              'display tabular mt-1 break-words text-[28px] leading-8 text-[var(--title)]',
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
