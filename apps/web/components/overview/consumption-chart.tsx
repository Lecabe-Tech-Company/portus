'use client';

import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { formatCompact, formatInteger, plural } from '@/components/connector/format';
import { Segment } from '@/components/ui/segment';
import { smoothPath } from '@/lib/smooth-path';
import { cn } from '@/lib/utils';
import { dayLabel, type Measure, type OverviewUsage } from './types';

interface Point { key: string; name: string; calls: number; errors: number; tokens: number }

const hourOf = new Intl.DateTimeFormat('pt-BR', { hour: 'numeric' });
const dayAndHour = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', hour: 'numeric' });

/** Uma janela de N dias começa no meio de um dia: o primeiro ponto, pela metade, pareceria uma queda. */
const wholeDays = ({ byDay, days }: OverviewUsage) => (byDay.length > days ? byDay.slice(-days) : byDay);

const pointsOf = (usage: OverviewUsage): (Point & { tick: string })[] =>
  usage.byHour?.length
    ? usage.byHour.map(({ hour, ...row }) => ({ ...row, key: hour, name: `${dayAndHour.format(new Date(hour))}h`, tick: `${hourOf.format(new Date(hour))}h` }))
    : wholeDays(usage).map(({ day, ...row }) => ({ ...row, key: day, name: dayLabel(day), tick: dayLabel(day) }));

const STEPS = [1, 2, 3, 4, 5, 6, 8, 10];
/** Topo do eixo: o primeiro número redondo que cobre o maior valor. */
function axisTop(peak: number) {
  if (peak <= 4) return 4;
  const scale = 10 ** Math.floor(Math.log10(peak));
  return STEPS.map((step) => step * scale).find((value) => value >= peak)!;
}

const MAX_TICKS = 7;

/** Linha do período: chamadas com sucesso e com erro, ou tokens. Mouse, toque ou setas leem cada ponto. */
export function ConsumptionChart({ usage, measure, onMeasure, busy, text }: {
  usage: OverviewUsage;
  measure: Measure;
  onMeasure: (measure: Measure) => void;
  busy: boolean;
  text: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const points = useMemo(() => pointsOf(usage), [usage]);
  const calls = measure === 'calls';
  const lines = useMemo(() => {
    const series: { id: string; color: string; value: (point: Point) => number }[] = calls
      ? [{ id: 'ok', color: 'var(--chart-success)', value: (point) => point.calls - point.errors }, { id: 'error', color: 'var(--chart-error)', value: (point) => point.errors }]
      : [{ id: 'tokens', color: 'var(--chart-2)', value: (point) => point.tokens }];
    const top = axisTop(Math.max(0, ...points.flatMap((point) => series.map(({ value }) => value(point)))));
    const place = (value: number, i: number) => [(100 * (i + 0.5)) / points.length, 100 - (100 * value) / top] as const;
    return { top, series: series.map((line) => ({ ...line, dots: points.map((point, i) => place(line.value(point), i)) })) };
  }, [points, calls]);

  const say = (point: Pick<Point, 'calls' | 'errors' | 'tokens'>) =>
    calls ? `${plural(point.calls, 'chamada', 'chamadas')}, ${formatInteger(point.errors)} com erro` : `${formatCompact(point.tokens)} tokens`;
  const total = { calls: usage.totals.calls, errors: usage.totals.errors, tokens: usage.totals.totalTokens };
  const point = active === null ? undefined : points[active];
  const readout = point ? `${point.name}: ${say(point)}` : `${say(total)} ${text}`;
  const every = Math.ceil(points.length / MAX_TICKS);
  const last = points.length - 1;

  const move = (event: React.KeyboardEvent) => {
    const from = active ?? (event.key === 'ArrowLeft' ? points.length : -1);
    const goal = { ArrowRight: Math.min(last, from + 1), ArrowLeft: Math.max(0, from - 1), Home: 0, End: last }[event.key];
    if (goal === undefined) return;
    event.preventDefault();
    setActive(goal);
  };
  const pick = (event: React.PointerEvent) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    setActive(Math.min(last, Math.max(0, Math.floor(((event.clientX - left) / width) * points.length))));
  };

  return (
    <section aria-labelledby="consumption" className="flex min-w-0 flex-col border-t border-[var(--border-field)] pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="consumption" className="text-[16px] leading-6 text-[var(--title)]">Consumo</h2>
        <Segment label="Medida" value={measure} onChange={onMeasure} disabled={busy} options={[{ value: 'calls', label: 'Chamadas' }, { value: 'tokens', label: 'Tokens' }]} />
      </div>
      <div className="mb-2 mt-1 flex flex-wrap justify-between gap-x-4 text-[13px] leading-5 text-[var(--muted)]">
        <p aria-live="polite">{readout}</p>
        {calls && <p className="flex gap-4 text-[12px]"><Legend color="var(--chart-success)">Com sucesso</Legend><Legend color="var(--chart-error)">Com erro</Legend></p>}
      </div>
      <div className="flex min-h-40 flex-1 gap-2">
        <div aria-hidden="true" className="mb-6 flex flex-col justify-between text-right text-[12px] leading-4 text-[var(--muted)]">
          <span>{formatCompact(lines.top)}</span><span>{formatCompact(lines.top / 2)}</span><span>0</span>
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          <div role="group" tabIndex={0} aria-label={`Gráfico de consumo: ${say(total)} ${text}. Use as setas para ver cada ponto.`}
            onKeyDown={move} onBlur={() => setActive(null)} onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setActive(null)}
            className="relative min-h-0 flex-1 cursor-crosshair touch-pan-y bg-[linear-gradient(var(--chart-grid),var(--chart-grid)),linear-gradient(var(--chart-grid),var(--chart-grid)),linear-gradient(var(--border-strong),var(--border-strong))] bg-[length:100%_1px] bg-[position:top,center,bottom] bg-no-repeat">
            {active !== null && <span aria-hidden="true" className="absolute inset-y-0 bg-[var(--surface-hover)]" style={{ left: `${(100 * active) / points.length}%`, width: `${100 / points.length}%` }} />}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
              {lines.series.map(({ id, color, dots }) => (
                <motion.path key={`${id}-${usage.from}-${usage.to}-${points.length}`} d={smoothPath(dots)} fill="none" style={{ stroke: color }} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke"
                  initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }} />
              ))}
            </svg>
            {lines.series.flatMap(({ id, color, dots }) => dots.map(([x, y], i) => (points.length <= MAX_TICKS + 1 || i === active) && (
              <span key={`${id}-${i}`} aria-hidden="true" className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-1 ring-[var(--background)]" style={{ left: `${x}%`, top: `${y}%`, background: color }} />
            )))}
          </div>
          <div aria-hidden="true" className="mt-2 flex h-4 text-[12px] leading-4 text-[var(--muted)]">
            {points.map((item, i) => <span key={item.key} className="flex w-0 flex-1 justify-center whitespace-nowrap">{(last - i) % every === 0 && item.tick}</span>)}
          </div>
        </div>
      </div>
    </section>
  );
}

function Legend({ color, children }: { color: string; children: React.ReactNode }) {
  return <span className="inline-flex items-center gap-2"><i aria-hidden="true" className={cn('size-2 rounded-full')} style={{ background: color }} />{children}</span>;
}
