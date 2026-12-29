import { HeroSkeleton } from '@/components/connector/connector-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { MethodListSkeleton } from './method-list';

export function ConnectSkeleton() {
  return (
    <div role="status" aria-label="Carregando">
      <HeroSkeleton />
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(280px,2fr)_minmax(0,3fr)] lg:gap-8">
        <div><Skeleton className="mb-2 h-6 w-36" /><MethodListSkeleton count={2} /></div>
        <Skeleton className="h-52 rounded-[var(--radius-tile)]" />
      </div>
    </div>
  );
}
