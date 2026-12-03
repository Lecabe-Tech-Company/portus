'use client';

import { useState } from 'react';

type Day = { day: string; first: number; second: number; calls: number };

const nf = new Intl.NumberFormat('pt-BR');
const date = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: '2-digit', month: '2-digit' });

export function DailyChart({ data, tokens = false }: { data: Day[]; tokens?: boolean }) {
  const [picked, setPicked] = useState<string>();
  const index = Math.max(0, data.findIndex((row) => row.day === picked));
  const active = data[index];
  const peak = Math.max(0, ...data.map((row) => row.first + row.second));
  const series = tokens ? ['Entrada', 'Saída'] : ['OK', 'Com erro'];
  const secondColor = tokens ? 'var(--chart-2)' : 'var(--danger)';

  if (!active || !peak) {
    return <p className="grid min-h-32 place-items-center px-4 text-sm text-[var(--muted)]">
      {tokens ? 'Nenhum token registrado no período.' : 'Nenhuma chamada registrada no período.'}
    </p>;
  }

  return (
    <figure className="min-w-0 py-3">
      <div className="flex h-20 items-end justify-around gap-px sm:gap-1" aria-hidden="true">
        {data.map((row) => (
          <div key={row.day} onPointerMove={() => setPicked(row.day)} onPointerDown={() => setPicked(row.day)}
            className="flex h-full min-w-0 max-w-6 flex-1 cursor-crosshair flex-col justify-end rounded-sm"
            style={{ background: row.day === active.day ? 'var(--surface-muted)' : undefined }}>
            <i style={{ height: (100 * row.second / peak) + '%', background: secondColor }} />
            <i style={{ height: (100 * row.first / peak) + '%', background: 'var(--chart-1)' }} />
          </div>
        ))}
      </div>
      {data.length > 1 && <input type="range" aria-label="Inspecionar dia do gráfico"
        aria-valuetext={date.format(new Date(active.day))} min={0} max={data.length - 1} value={index}
        onChange={(event) => setPicked(data[Number(event.target.value)].day)}
        className="block h-5 w-full cursor-pointer accent-[var(--accent)]" />}
      <div className="mt-1 flex justify-between text-xs text-[var(--muted)]" aria-hidden="true">
        <span>{date.format(new Date(data[0].day))}</span>{data.length > 1 && <span>{date.format(new Date(data[data.length - 1].day))}</span>}
      </div>
      <figcaption className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--border)] pt-2 text-xs tabular-nums">
        <time dateTime={active.day} className="font-semibold">{date.format(new Date(active.day))}</time>
        {[active.first, active.second].map((value, i) => (
          <span key={series[i]} className="inline-flex items-center gap-1.5"><i aria-hidden="true" className="size-2 rounded-sm" style={{ background: i ? secondColor : 'var(--chart-1)' }} />
            {series[i]} {nf.format(value)}
          </span>
        ))}
        <span>{nf.format(active.calls)} chamadas</span>
        {tokens && active.calls > 0 && <span>{nf.format(Math.round((active.first + active.second) / active.calls))} tokens/chamada</span>}
      </figcaption>
    </figure>
  );
}

export function DailyCallsChart({ data }: { data: { day: string; calls: number; errors: number }[] }) {
  return <DailyChart data={data.map((row) => ({ ...row, first: row.calls - row.errors, second: row.errors }))} />;
}
