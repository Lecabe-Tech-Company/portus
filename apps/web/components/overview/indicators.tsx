import { Check, CircleX, TriangleAlert, type LucideIcon } from 'lucide-react';
import { formatCompact, formatDuration, formatInteger, formatPercent } from '@/components/connector/format';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import type { OverviewFilters, OverviewUsage } from './types';

interface Grade { label: string; icon: LucideIcon; className: string }

const GOOD: Grade = { label: 'Bom', icon: Check, className: 'text-[var(--positive)]' };
const NORMAL: Grade = { ...GOOD, label: 'Normal' };
const WARN: Grade = { label: 'Atenção', icon: TriangleAlert, className: 'text-[var(--warning)]' };
const BAD: Grade = { label: 'Ruim', icon: CircleX, className: 'text-[var(--danger)]' };

/** Limites das notas. Mudar aqui muda a nota e a explicação dela. */
const SUCCESS = { good: 0.99, bad: 0.95 };
const RESPONSE_MS = { good: 1000, bad: 5000 };
const VOLUME_CHANGE = 0.2;

interface Indicator { label: string; value: string; hint: string; grade?: Grade; rule?: string }

const BEFORE = { 1: ['que no dia anterior', 'Igual ao dia anterior'], 7: ['que na semana anterior', 'Igual à semana anterior'] } as const;

/** Compara com o período anterior. Sem base (conta nova ou janela longa), não inventa variação. */
function volume(now: number, before: number | undefined, period: OverviewFilters['period']): Pick<Indicator, 'hint' | 'grade' | 'rule'> {
  if (period !== '1' && period !== '7') return { hint: 'no período' };
  const [suffix, same] = BEFORE[period];
  if (before === undefined) return { hint: ' ' };
  if (!before) return { hint: now ? 'Sem uso no período anterior' : 'Nada no período' };
  const change = now / before - 1;
  const hint = Math.abs(change) < 0.005 ? same : `${formatPercent(Math.abs(change), 1)} ${change < 0 ? 'menos' : 'mais'} ${suffix}`;
  return { hint, grade: Math.abs(change) <= VOLUME_CHANGE ? NORMAL : WARN, rule: 'Atenção quando varia mais de 20%' };
}

function indicatorsOf({ totals }: OverviewUsage, previous: OverviewUsage | undefined, period: OverviewFilters['period']): Indicator[] {
  const { calls, errors, p95Ms, totalTokens } = totals;
  const success = calls ? 1 - errors / calls : 1;
  return [
    { label: 'Chamadas', value: formatInteger(calls), ...volume(calls, previous?.totals.calls, period) },
    {
      label: 'Taxa de sucesso',
      value: calls ? formatPercent(calls - errors, calls) : '–',
      hint: calls ? `${formatInteger(errors)} com erro, meta de 99%` : 'Sem chamadas no período',
      grade: calls ? (success >= SUCCESS.good ? GOOD : success >= SUCCESS.bad ? WARN : BAD) : undefined,
      rule: 'Bom a partir de 99%, ruim abaixo de 95%',
    },
    {
      label: 'Tempo de resposta',
      value: calls ? formatDuration(p95Ms) : '–',
      hint: calls ? '95% das chamadas, meta de 1 s' : 'Sem chamadas no período',
      grade: calls ? (p95Ms <= RESPONSE_MS.good ? GOOD : p95Ms <= RESPONSE_MS.bad ? WARN : BAD) : undefined,
      rule: 'Bom até 1 s, ruim acima de 5 s, em 95% das chamadas',
    },
    { label: 'Tokens', value: formatCompact(totalTokens), ...volume(totalTokens, previous?.totals.totalTokens, period) },
  ];
}

const GRID = 'grid shrink-0 grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4';
const CELL = 'min-w-0 border-t border-[var(--border-field)] pt-2';

/** Quatro medidas abertas na página, cada uma dizendo se está boa ou se pede atenção. */
export function Indicators({ usage, previous, period }: { usage: OverviewUsage; previous?: OverviewUsage; period: OverviewFilters['period'] }) {
  return (
    <dl aria-label="Indicadores do período" className={GRID}>
      {indicatorsOf(usage, previous, period).map(({ label, value, hint, grade, rule }) => (
        <div key={label} className={CELL}>
          <dt className="flex min-h-5 flex-wrap items-center justify-between gap-x-2 text-[13px] leading-5 text-[var(--muted)]">
            {label}
            {grade && <span title={rule} className={cn('inline-flex items-center gap-1 font-semibold', grade.className)}><grade.icon className="size-4" aria-hidden="true" />{grade.label}</span>}
          </dt>
          <dd className="display my-1 text-[28px] leading-8 tabular-nums text-[var(--title)]">{value}</dd>
          <dd className="text-[13px] leading-5 text-[var(--muted)]">{hint}</dd>
        </div>
      ))}
    </dl>
  );
}

export function IndicatorsSkeleton() {
  return (
    <div aria-hidden="true" className={GRID}>
      {Array.from({ length: 4 }, (_, i) => <div key={i} className={CELL}><Skeleton className="mt-1 h-4 w-24" /><Skeleton className="my-2 h-7 w-28" /><Skeleton className="h-4 w-36 max-w-full" /></div>)}
    </div>
  );
}
