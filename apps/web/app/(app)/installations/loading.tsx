import { Skeleton, SkeletonRows } from '@/components/ui/skeleton';

/** Entrada em Conectores antes de a tela chegar. As páginas de conector e de conexão têm o próprio skeleton. */
export default function InstallationsLoading() {
  return (
    <div role="status" aria-label="Carregando">
      <div className="-mx-4 mb-4 flex h-[var(--bar-height)] items-center border-b border-[var(--border)] px-4 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8"><Skeleton className="h-8 w-80 max-w-full" /></div>
      <SkeletonRows count={8} />
    </div>
  );
}
