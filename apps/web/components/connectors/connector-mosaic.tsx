'use client';

import { useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { LoadMore } from '@/components/ui/load-more';
import { Skeleton } from '@/components/ui/skeleton';
import { useInfinite } from '@/lib/use-infinite';
import { cn } from '@/lib/utils';
import { ConnectorTile, TILE, tileSpan, type CatalogActions } from './connector-tile';
import { catalogSizes, closeRow, installedSizes, type TileSize } from './mosaic-layout';
import { isUrgent, type ConnectorItem, type InstalledConnector } from './use-connectors';

export const MOSAIC = 'grid grid-cols-1 gap-3 [grid-auto-flow:dense] sm:auto-rows-[minmax(176px,auto)] sm:grid-cols-2 sm:gap-4 xl:grid-cols-4';
const PAGE = 24;
/** Quantas das próximas peças já aparecem como skeleton no fim da lista. */
const AHEAD = 4;

function sizesOf(items: readonly ConnectorItem[]): TileSize[] {
  const mine = items.filter((item): item is InstalledConnector => item.kind === 'installed');
  const installed = installedSizes(mine.map((item) => ({ calls: item.calls, attention: isUrgent(item) })));
  return closeRow([...installed, ...catalogSizes(installed, items.length - mine.length)]);
}

/** Peças de tamanhos diferentes: quem pede ação vem primeiro e o mais usado é o maior. */
export function ConnectorMosaic({ items, label, resetKey, actions }: { items: ConnectorItem[]; label: string; resetKey: string; actions: CatalogActions }) {
  const { visible, hasMore, showMore, endRef } = useInfinite(items, { size: PAGE, resetKey });
  const sizes = useMemo(() => sizesOf(items), [items]);
  return (
    <>
      <ul aria-label={label} className={MOSAIC}>
        <AnimatePresence initial={false} mode="popLayout">
          {visible.map((item, i) => (
            <motion.li key={item.key} layout="position" initial={{ opacity: 0, y: 12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.94 }}
              transition={{ duration: 0.24, ease: 'easeOut', delay: Math.min(i % PAGE, 8) * 0.02 }} className={cn('min-w-0', tileSpan(sizes[i]))}>
              <ConnectorTile item={item} size={sizes[i]} actions={actions} />
            </motion.li>
          ))}
        </AnimatePresence>
        {hasMore && items.slice(visible.length, visible.length + AHEAD).map((item, i) => (
          <li key={item.key} aria-hidden="true" className={cn('min-w-0', tileSpan(sizes[visible.length + i]))}><TileSkeleton /></li>
        ))}
      </ul>
      {hasMore && <LoadMore ref={endRef} rows={0} onClick={showMore} />}
    </>
  );
}

function TileSkeleton() {
  return (
    <div className={cn(TILE, 'min-h-32 gap-3 bg-[var(--tile)]')}>
      <div className="flex gap-3"><Skeleton className="size-10" /><div className="grid flex-1 content-center gap-1"><Skeleton className="h-4 w-28 max-w-full" /><Skeleton className="h-3 w-20 max-w-full" /></div></div>
      <Skeleton className="h-4 w-4/5" />
      <div className="mt-auto flex items-end justify-between"><Skeleton className="h-5 w-28" /><Skeleton className="h-8 w-20" /></div>
    </div>
  );
}

const LOADING: TileSize[] = ['wide', 'wide', 'large', 'wide', 'small', 'small'];

export function MosaicSkeleton() {
  return (
    <div role="status" aria-label="Carregando conectores" className={MOSAIC}>
      {LOADING.map((size, i) => <div key={i} className={cn('min-w-0', tileSpan(size))}><TileSkeleton /></div>)}
    </div>
  );
}
