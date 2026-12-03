'use client';

import { useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * UX-01: no celular, páginas com várias seções mostram uma de cada vez (sem scroll vertical).
 * No desktop (lg+) o controle some e todas as seções aparecem juntas.
 * Uso: const s = useMobileSections(['resumo', 'graficos']); <MobileSectionTabs {...s} labels={...} />
 * e em cada seção: className={s.hiddenUnless('graficos')}.
 */
export function useMobileSections<K extends string>(keys: readonly K[]) {
  const [current, setCurrent] = useState<K>(keys[0]);
  return {
    keys,
    current,
    setCurrent,
    hiddenUnless: (key: K) => (key === current ? '' : 'max-lg:hidden'),
  };
}

export function MobileSectionTabs<K extends string>({
  keys,
  current,
  setCurrent,
  labels,
  className,
}: {
  keys: readonly K[];
  current: K;
  setCurrent: (k: K) => void;
  labels: Record<K, string>;
  className?: string;
}) {
  return (
    <div role="tablist" aria-label="Seções da página" className={cn('mb-3 flex shrink-0 gap-1 rounded-lg bg-[var(--surface-muted)] p-1 lg:hidden', className)}>
      {keys.map((k) => (
        <button
          key={k}
          type="button"
          role="tab"
          aria-selected={current === k}
          onClick={() => setCurrent(k)}
          className={cn(
            'h-9 flex-1 rounded-md px-2 text-[13px] font-medium',
            current === k ? 'bg-[var(--surface)] text-[var(--title)] shadow-sm' : 'text-[var(--muted)] hover:text-[var(--title)]',
          )}
        >
          {labels[k]}
        </button>
      ))}
    </div>
  );
}
