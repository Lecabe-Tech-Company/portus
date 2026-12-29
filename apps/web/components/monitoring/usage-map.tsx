'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { formatNumber, formatPercent } from './format';
import { treemap } from './treemap';

const COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)'];

export interface MapItem {
  id: string;
  name: string;
  value: number;
  /** Quando existe, a peça é um botão que abre este recorte. */
  onPick?: () => void;
}

type Tile = MapItem & { color: string };

/** Peças com nome próprio. As cinco maiores ganham cor; as outras ficam neutras, porque o nome já diz quem são. */
const NAMED = { min: COLORS.length, max: 10 };
/** Área em que nome, quantidade e porcentagem ainda cabem. */
const TILE_AREA = 28_000;

function tilesOf(items: MapItem[], area: number): Tile[] {
  const named = Math.min(NAMED.max, Math.max(NAMED.min, Math.floor(area / TILE_AREA)));
  const sorted = items.filter((item) => item.value > 0).sort((a, b) => b.value - a.value);
  const top = sorted.slice(0, named).map((item, i) => ({ ...item, color: COLORS[i] ?? 'var(--chart-rest)' }));
  const rest = sorted.slice(named);
  if (!rest.length) return top;
  const value = rest.reduce((sum, item) => sum + item.value, 0);
  return [...top, { id: 'rest', name: rest.length === 1 ? rest[0].name : `Outros ${rest.length}`, value, color: 'var(--chart-rest)' }];
}

/** Quem mais consome, em peças do tamanho da participação. */
export function UsageMap({ items, unit, label }: { items: MapItem[]; unit: string; label: string }) {
  const ref = useRef<HTMLUListElement>(null);
  const [size, setSize] = useState({ width: 900, height: 300 });
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize({ width: entry.contentRect.width, height: Math.max(1, entry.contentRect.height) }));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  const tiles = tilesOf(items, size.width * size.height);
  const total = tiles.reduce((sum, tile) => sum + tile.value, 0);

  return (
    <ul ref={ref} aria-label={label} className="relative min-h-40 flex-1 max-lg:h-[400px] max-lg:flex-none">
      {treemap(tiles, (tile) => tile.value, size.width / size.height).map(({ item, left, top, width, height }, i) => (
        <motion.li key={item.id} initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.2, delay: i * 0.03 }}
          className="@container absolute p-0.5" style={{ left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` }}>
          <MapTile tile={item} share={item.value / total} unit={unit} />
        </motion.li>
      ))}
    </ul>
  );
}

function MapTile({ tile, share, unit }: { tile: Tile; share: number; unit: string }) {
  const content = (
    <>
      <span className="flex w-full flex-wrap items-baseline justify-between gap-x-2">
        <span className="min-w-0 truncate font-semibold">{tile.name}</span>
        <span className="tabular-nums @max-[104px]:hidden">{formatNumber(tile.value)} {unit}</span>
      </span>
      <span className="display text-[clamp(14px,18cqi,28px)] leading-tight tabular-nums">{formatPercent(share)}</span>
    </>
  );
  const className = 'flex size-full flex-col items-start justify-between gap-1 overflow-hidden rounded-[var(--radius-card)] px-3 py-2 text-left text-[13px] leading-5 text-[var(--title)] sm:px-4 sm:py-3';
  const style = { background: `color-mix(in srgb, ${tile.color} 32%, var(--background))` };
  if (!tile.onPick) return <div className={className} style={style}>{content}</div>;
  return <button type="button" title={`Ver só ${tile.name}`} onClick={tile.onPick} className={`${className} hover:brightness-95`} style={style}>{content}</button>;
}
