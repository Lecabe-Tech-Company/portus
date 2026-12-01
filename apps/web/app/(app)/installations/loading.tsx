import { Skeleton } from '@/components/ui/skeleton';

export default function ConnectorLoading() {
  return (
    <div role="status" className="grid max-w-3xl gap-6">
      <span className="sr-only">Carregando conector…</span>
      <Skeleton className="h-4 w-32" />
      <div className="flex items-center gap-3"><Skeleton className="size-12" /><Skeleton className="h-7 w-1/2" /></div>
      <Skeleton className="mb-3 h-4 w-3/4" />
      {[0, 1].map((row) => (
        <div key={row} className="grid gap-2"><Skeleton className="h-4 w-28" /><Skeleton className="h-10 w-full" /></div>
      ))}
    </div>
  );
}
