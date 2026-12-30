'use client';

import { useRef, useState } from 'react';
import { motion } from 'motion/react';

type Day = { day: string; first: number; second: number; calls: number };

const number = new Intl.NumberFormat('pt-BR');
// O servidor agrupa por dia em UTC.
const short = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: '2-digit', month: '2-digit' });
const long = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });

const SERIES = {
  calls: [{ label: 'Com sucesso', color: 'var(--chart-success)' }, { label: 'Com erro', color: 'var(--chart-error)' }],
  tokens: [{ label: 'Entrada', color: 'var(--chart-4)' }, { label: 'Saída', color: 'var(--chart-5)' }],
};

/** Colunas por dia, com a leitura do dia escolhido. Largo o bastante, a leitura fica ao lado das colunas. */
export function DailyChart({ data, tokens = false }: { data: Day[]; tokens?: boolean }) {
  const [picked, setPicked] = useState<string>();
  const columns = useRef<HTMLDivElement>(null);
  const found = data.findIndex((row) => row.day === picked);
  const index = found < 0 ? data.length - 1 : found;
  const active = data[index];
  const peak = Math.max(0, ...data.map((row) => row.first + row.second));
  const series = SERIES[tokens ? 'tokens' : 'calls'];

  if (!active || !peak) {
    return <p className="grid min-h-32 place-items-center px-4 text-[13px] text-[var(--muted)]">
      {tokens ? 'Nenhum token registrado no período.' : 'Nenhuma chamada registrada no período.'}
    </p>;
  }

  const pickAt = (event: React.PointerEvent) => {
    const { left, width } = columns.current!.getBoundingClientRect();
    const at = Math.floor(((event.clientX - left) / width) * data.length);
    setPicked(data[Math.min(data.length - 1, Math.max(0, at))].day);
  };

  return (
    <figure className="@container min-w-0">
      <div className="grid gap-4 @3xl:grid-cols-[208px_minmax(0,1fr)] @3xl:items-end @3xl:gap-6">
        <figcaption className="text-[13px] text-[var(--muted)]">
          <strong className="display block text-[28px] leading-10 tabular-nums text-[var(--title)]">{number.format(tokens ? active.first + active.second : active.calls)}</strong>
          <span className="block">{tokens ? 'tokens' : active.calls === 1 ? 'chamada' : 'chamadas'}, <time dateTime={active.day}>{long.format(new Date(active.day))}</time></span>
          <span className="mt-1 flex flex-wrap gap-x-4 tabular-nums">
            {[active.first, active.second].map((value, i) => (
              <span key={series[i].label} className="inline-flex items-center gap-1.5">
                <i aria-hidden="true" className="size-2 rounded-sm" style={{ background: series[i].color }} />{series[i].label} {number.format(value)}
              </span>
            ))}
            {tokens && active.calls > 0 && <span>{number.format(Math.round((active.first + active.second) / active.calls))} por chamada</span>}
          </span>
        </figcaption>
        <div className="min-w-0">
          <div className="relative">
            {data.length > 1 && (
              <input type="range" aria-label="Inspecionar dia do gráfico" aria-valuetext={short.format(new Date(active.day))} min={0} max={data.length - 1} value={index}
                onChange={(event) => setPicked(data[Number(event.target.value)].day)} className="peer pointer-events-none absolute inset-0 size-full opacity-0" />
            )}
            <div ref={columns} aria-hidden="true" onPointerMove={pickAt} onPointerDown={pickAt}
              className="flex h-24 cursor-pointer touch-pan-y items-end border-b border-[var(--border-field)] peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--focus-ring)]">
              {data.map((row, i) => (
                <div key={row.day} className={`relative flex h-full min-w-0 flex-1 flex-col justify-end px-px sm:px-0.5 ${i === index ? 'bg-[var(--selected)]' : ''}`}>
                  {i === index && <span className="absolute inset-x-0 top-full h-1 bg-[var(--title)]" />}
                  <motion.div initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 0.3, delay: i * 0.008, ease: 'easeOut' }}
                    className="flex origin-bottom flex-col overflow-hidden rounded-t" style={{ height: `${(100 * (row.first + row.second)) / peak}%` }}>
                    <i className="block shrink-0" style={{ height: `${(100 * row.second) / (row.first + row.second || 1)}%`, background: series[1].color }} />
                    <i className="block min-h-0 flex-1" style={{ background: series[0].color }} />
                  </motion.div>
                </div>
              ))}
            </div>
          </div>
          <div className="mt-2 flex justify-between text-[12px] leading-4 text-[var(--muted)]" aria-hidden="true">
            <span>{short.format(new Date(data[0].day))}</span>
            {data.length > 1 && <span>{short.format(new Date(data[data.length - 1].day))}</span>}
          </div>
        </div>
      </div>
    </figure>
  );
}

export function DailyCallsChart({ data }: { data: { day: string; calls: number; errors: number }[] }) {
  return <DailyChart data={data.map((row) => ({ ...row, first: row.calls - row.errors, second: row.errors }))} />;
}
