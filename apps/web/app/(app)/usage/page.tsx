'use client';

import { useState } from 'react';
import { PageHeader } from '@/components/page-header';
import { UsageOverview } from '@/components/usage-overview';
import { cn } from '@/lib/utils';

const RANGES = [1, 7, 30] as const;

export default function UsagePage() {
  const [days, setDays] = useState<number>(7);
  return (
    <>
      <PageHeader title="Uso" description="Métricas a partir dos metadados das chamadas. Guardamos 30 dias, sem conteúdo.">
        <div role="group" aria-label="Período" className="inline-flex rounded-[var(--radius-control)] border border-[var(--border)] p-0.5">
          {RANGES.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days === d}
              onClick={() => setDays(d)}
              className={cn(
                'h-7 cursor-pointer rounded-md px-3 text-[12.5px] font-medium transition-colors',
                days === d ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]' : 'text-[var(--muted)] hover:text-[var(--title)]',
              )}
            >
              {d === 1 ? '24 h' : `${d} dias`}
            </button>
          ))}
        </div>
      </PageHeader>
      <UsageOverview key={days} days={days} />
    </>
  );
}
