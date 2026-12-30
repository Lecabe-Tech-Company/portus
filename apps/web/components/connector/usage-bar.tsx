import { cn } from '@/lib/utils';

/** Barra de proporção. Decorativa: o número ao lado diz o mesmo. */
export function UsageBar({ share, className }: { share: number; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('block h-2 overflow-hidden rounded bg-[var(--chart-grid)]', className)}>
      <span className="block h-full origin-left rounded bg-[var(--chart-success)] transition-[width] duration-300" style={{ width: `${Math.round(100 * share)}%` }} />
    </span>
  );
}
