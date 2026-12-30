'use client';

import Link from 'next/link';
import { useState } from 'react';
import { motion } from 'motion/react';
import { formatCompact, formatInteger, formatPercent } from '@/components/connector/format';
import { Segment } from '@/components/ui/segment';
import type { Measure, OverviewUsage } from './types';

const SHOWN = 5;
const COLORS = Array.from({ length: SHOWN }, (_, i) => `var(--chart-${i + 1})`);

interface Consumer { id: string; name: string; value: number; color: string; href?: string }

/** Os cinco maiores e o que sobra do total. */
function rank(rows: { id: string; name: string; value: number; href?: string }[], total: number, others: string): Consumer[] {
  const top = [...rows].sort((a, b) => b.value - a.value).filter((row) => row.value > 0).slice(0, SHOWN).map((row, i) => ({ ...row, color: COLORS[i] }));
  const rest = total - top.reduce((sum, row) => sum + row.value, 0);
  return rest > total * 0.005 ? [...top, { id: 'rest', name: others, value: rest, color: 'var(--chart-rest)' }] : top;
}

export function TopConsumers({ usage, measure }: { usage: OverviewUsage; measure: Measure }) {
  const [by, setBy] = useState<'grant' | 'tool'>('grant');
  const total = measure === 'calls' ? usage.totals.calls : usage.totals.totalTokens;
  const format = measure === 'calls' ? formatInteger : formatCompact;
  const consumers = by === 'grant'
    ? rank(usage.byGrant.map((row) => ({ id: row.grantId ?? 'none', name: row.grantId ? row.grantName : 'Sem conexão', value: row[measure], href: row.grantId ? `/credentials/${row.grantId}` : undefined })), total, 'Outras conexões')
    : rank((measure === 'calls' ? usage.topTools : usage.heaviestTools).map((row) => ({ id: `${row.mcp}/${row.tool}`, name: `${row.mcp}.${row.tool}`, value: row[measure], href: `/monitoring?tab=usage&mcp=${encodeURIComponent(row.mcp)}` })), total, 'Outras ferramentas');

  return (
    <section aria-labelledby="consumers" className="flex min-w-0 flex-col border-t border-[var(--border-field)] pt-2">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 id="consumers" className="text-[16px] leading-6 text-[var(--title)]">Quem mais consome</h2>
        <Segment label="Agrupar por" value={by} onChange={setBy} options={[{ value: 'grant', label: 'Conexão' }, { value: 'tool', label: 'Ferramenta' }]} />
      </div>
      {!consumers.length && <p className="py-6 text-[13px] text-[var(--muted)]">Aparece aqui quem usar o Plugway no período.</p>}
      {consumers.length > 0 && (
        <>
          <div aria-hidden="true" className="mb-2 flex h-4 shrink-0 gap-0.5 overflow-hidden rounded">
            {consumers.map((row) => <motion.span key={row.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.24 }} style={{ flex: `${row.value} 1 0`, background: row.color }} />)}
          </div>
          <ul className="flex flex-1 flex-col text-[13px] leading-6">
            {consumers.map((row) => (
              <li key={row.id} className="flex max-h-10 min-h-7 flex-1 items-center gap-2">
                <i aria-hidden="true" className="size-2 shrink-0 rounded-sm" style={{ background: row.color }} />
                {row.href
                  ? <Link href={row.href} title={row.name} className="min-w-0 truncate text-[var(--title)] underline-offset-4 hover:underline">{row.name}</Link>
                  : <span className="min-w-0 truncate text-[var(--title)]">{row.name}</span>}
                <span className="ml-auto shrink-0 tabular-nums text-[var(--muted)]">{format(row.value)}</span>
                <strong className="w-12 shrink-0 text-right font-semibold tabular-nums text-[var(--title)]">{formatPercent(row.value, total)}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
