'use client';

import { memo, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { CallLog } from '@/lib/types';
import { cn } from '@/lib/utils';
import { CALL_RESULTS } from './call-result';
import { formatDuration } from './format';
import { axisLabel, momentLabel } from './periods';
import { RangeHandle } from './range-handle';

/** Escala logarítmica: de 10 ms ao maior tempo, com 12 s de mínimo no topo. */
const LOW = 1;
const TICKS = [100, 1_000, 10_000, 100_000];
const heightOf = (ms: number, high: number) => 100 - (100 * (Math.log10(Math.max(10, ms)) - LOW)) / (high - LOW);

/** Acima disso os ícones de problema encolhem para não se cobrirem. */
const DENSE_PROBLEMS = 24;

export type TimeRange = [from: number, to: number];

interface Domain {
  from: number;
  until: number;
  /** log10 do topo do gráfico. */
  high: number;
}

const leftOf = (call: CallLog, { from, until }: Domain) => (100 * (Date.parse(call.createdAt) - from)) / (until - from);

/** Um ponto por chamada. Só redesenha quando a lista ou a escala muda, não a cada passagem do ponteiro. */
const Dots = memo(function Dots({ calls, from, until, high }: { calls: CallLog[] } & Domain) {
  const domain = { from, until, high };
  const problems = calls.filter((call) => call.status !== 'ok');
  const dense = problems.length > DENSE_PROBLEMS;
  return (
    <>
      <svg className="absolute inset-0 size-full overflow-visible">
        {calls.map((call) => call.status === 'ok' && (
          <circle key={call.id} data-call={call.id} cx={`${leftOf(call, domain)}%`} cy={`${heightOf(call.durationMs, high)}%`}
            className="cursor-pointer fill-[var(--chart-success)] stroke-transparent [r:4px] max-lg:[r:3px]" fillOpacity={0.8} strokeWidth={8} pointerEvents="all" />
        ))}
      </svg>
      {problems.map((call) => {
        const { icon: Icon } = CALL_RESULTS[call.status];
        return (
          <span key={call.id} data-call={call.id} style={{ left: `${leftOf(call, domain)}%`, top: `${heightOf(call.durationMs, high)}%` }}
            className={cn('absolute grid -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full bg-[var(--danger-soft)] text-[var(--danger)] max-lg:size-4', dense ? 'size-4' : 'size-6')}>
            <Icon className={cn('max-lg:size-3', dense ? 'size-3' : 'size-3.5')} strokeWidth={1.75} />
          </span>
        );
      })}
    </>
  );
});

/** Tempo por duração. Arrastar escolhe um período; as duas alças fazem o mesmo pelo teclado. */
export function CallScatter({ calls, from, until, steps, range, onRange, hovered, onHover, onOpen }: {
  calls: CallLog[];
  from: number;
  until: number;
  steps: number;
  range: TimeRange | null;
  onRange: (range: TimeRange | null) => void;
  hovered: string;
  onHover: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const start = useRef<{ at: number; call?: string } | null>(null);
  const [drag, setDrag] = useState<TimeRange | null>(null);
  const length = until - from;
  const high = useMemo(() => Math.log10(calls.reduce((max, call) => Math.max(max, call.durationMs), 12_000)), [calls]);
  const domain = { from, until, high };
  const active = hovered ? calls.find((call) => call.id === hovered) : undefined;
  const area = drag ?? range;
  const share = (time: number) => (100 * (time - from)) / length;

  const timeAt = (event: React.PointerEvent) => {
    const { left, width } = box.current!.getBoundingClientRect();
    return from + length * Math.min(1, Math.max(0, (event.clientX - left) / width));
  };
  const callAt = (event: React.PointerEvent) => (event.target as Element).closest<HTMLElement>('[data-call]')?.dataset.call;

  function onPointerDown(event: React.PointerEvent) {
    if (event.button) return;
    start.current = { at: timeAt(event), call: callAt(event) };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function onPointerMove(event: React.PointerEvent) {
    if (!start.current) return onHover(callAt(event) ?? '');
    const at = timeAt(event);
    // Menos de 1% da largura ainda é um clique.
    if (drag || Math.abs(at - start.current.at) > length / 100) setDrag([Math.min(at, start.current.at), Math.max(at, start.current.at)]);
  }
  function onPointerUp() {
    const begin = start.current;
    start.current = null;
    setDrag(null);
    if (!begin) return;
    if (drag) onRange(drag);
    else if (begin.call) onOpen(begin.call);
    else onRange(null);
  }

  /** Alça na borda do gráfico equivale a não ter período escolhido. */
  const moveHandle = (edge: 0 | 1) => (time: number) => {
    const next: TimeRange = [...(range ?? [from, until])];
    next[edge] = edge ? Math.max(next[0], time) : Math.min(next[1], time);
    onRange(next[0] <= from && next[1] >= until ? null : next);
  };

  return (
    <div className="ml-12 mr-1 h-[clamp(176px,27vh,320px)] shrink-0 pb-8">
      <div ref={box} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
        onPointerCancel={() => { start.current = null; setDrag(null); }} onPointerLeave={() => onHover('')}
        className="relative h-full cursor-crosshair touch-pan-y select-none border-b border-[var(--border-strong)]">
        <div aria-hidden="true">
          {TICKS.filter((ms) => Math.log10(ms) <= high).map((ms) => (
            <div key={ms} className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[var(--chart-grid)]" style={{ top: `${heightOf(ms, high)}%` }}>
              <span className="absolute right-full -top-2 mr-2 whitespace-nowrap text-[12px] leading-4 text-[var(--muted)]">{formatDuration(ms)}</span>
            </div>
          ))}
          {Array.from({ length: steps + 1 }, (_, i) => (
            <span key={i} style={{ left: `${(100 * i) / steps}%` }}
              className={cn('absolute top-full mt-2 whitespace-nowrap text-[12px] leading-4 text-[var(--muted)]', i === steps ? '-translate-x-full' : i > 0 && '-translate-x-1/2', i % 2 && i < steps && 'max-sm:hidden')}>
              {i === steps ? 'agora' : axisLabel(from + (length * i) / steps, length)}
            </span>
          ))}
          <motion.div key={`${from}-${until}`} className="absolute inset-0" initial={{ clipPath: 'inset(-16px 100% -16px -16px)' }} animate={{ clipPath: 'inset(-16px -16px -16px -16px)' }} transition={{ duration: 0.4, ease: 'easeOut' }}>
            <Dots calls={calls} from={from} until={until} high={high} />
          </motion.div>
          {area && (
            <div className="pointer-events-none absolute inset-y-0 border-x border-[var(--accent-strong)] bg-[var(--accent)]/20" style={{ left: `${share(area[0])}%`, width: `${share(area[1]) - share(area[0])}%` }} />
          )}
          {active && !drag && (
            <div className="pointer-events-none absolute z-10" style={{ left: `${leftOf(active, domain)}%`, top: `${heightOf(active.durationMs, high)}%` }}>
              <span className="absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--title)]" />
              <span className={cn('absolute bottom-4 max-w-64 truncate rounded-[var(--radius-control)] bg-[var(--title)] px-2 py-1 text-[12px] leading-4 text-[var(--background)]', leftOf(active, domain) > 50 ? 'right-0' : 'left-0')}>
                {active.tool}, {formatDuration(active.durationMs)}{active.status === 'ok' ? '' : `, ${CALL_RESULTS[active.status].label.toLowerCase()}`}
              </span>
            </div>
          )}
        </div>
        <RangeHandle label="Início do período" position={share(range?.[0] ?? from)} text={momentLabel(range?.[0] ?? from, length)} onMove={(percent) => moveHandle(0)(from + (length * percent) / 100)} />
        <RangeHandle label="Fim do período" position={share(range?.[1] ?? until)} text={range ? momentLabel(range[1], length) : 'agora'} onMove={(percent) => moveHandle(1)(from + (length * percent) / 100)} />
      </div>
    </div>
  );
}
