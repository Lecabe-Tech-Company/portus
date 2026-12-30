import { ToolBrowserSkeleton } from '@/components/tool-browser';
import { Skeleton } from '@/components/ui/skeleton';
import { MetricsSkeleton } from './connector-metrics';

export function HeroSkeleton() {
  return (
    <div aria-hidden="true" className="flex shrink-0 items-center gap-4 rounded-[var(--radius-tile)] bg-[var(--tile)] px-6 py-4 max-sm:px-4">
      <Skeleton className="size-14 shrink-0 rounded-xl" />
      <div className="grid min-w-0 flex-1 gap-2"><Skeleton className="h-8 w-52 max-w-full" /><Skeleton className="h-4 w-80 max-w-full" /></div>
    </div>
  );
}

/** Página do conector enquanto carrega, com as medidas da página pronta. */
export function ConnectorSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <HeroSkeleton />
      <MetricsSkeleton />
      <div aria-hidden="true" className="mb-4 mt-4 flex h-10 shrink-0 items-center gap-6 border-b border-[var(--border-field)]">
        {['w-24', 'w-16', 'w-20', 'w-24'].map((width, i) => <Skeleton key={i} className={`h-4 ${width}`} />)}
      </div>
      <ToolBrowserSkeleton />
    </div>
  );
}
