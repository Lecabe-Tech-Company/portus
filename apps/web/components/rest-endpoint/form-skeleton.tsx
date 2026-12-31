import { Skeleton } from '@/components/ui/skeleton';

export function FormSkeleton() {
  return (
    <div role="status" aria-label="Carregando" className="grid gap-6">
      <Skeleton className="h-14 rounded-[var(--radius-card)]" />
      <Skeleton className="h-6 w-96 max-w-full" />
      <div className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="grid gap-4">{Array.from({ length: 4 }, (_, index) => <Skeleton key={index} className="h-12" />)}</div>
        <Skeleton className="h-40" />
      </div>
    </div>
  );
}
