'use client';

import Link from 'next/link';
import { SearchX } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiHome } from './api-home';
import { ApiStreet } from './api-street';
import styles from './street.module.css';
import { useAuthNotice } from './use-auth-notice';
import { useRestApis } from './use-rest-apis';

function StreetSkeleton() {
  return (
    <div role="status" aria-label="Carregando" className={styles.street} style={{ '--shops': 2 } as React.CSSProperties}>
      <div className={`${styles.row} ${styles.top}`}>
        <div><Skeleton className="size-10" /><Skeleton className="mt-4 h-10 w-36" /><Skeleton className="mt-3 h-4 w-44" /></div>
        <Skeleton className="h-52 rounded-[var(--radius-tile)]" />
        <Skeleton className="h-52 rounded-[var(--radius-tile)]" />
      </div>
      {Array.from({ length: 6 }, (_, index) => <div key={index} className={styles.row}><Skeleton className="h-8 w-44" /><Skeleton className="h-6" /><Skeleton className="h-6" /></div>)}
    </div>
  );
}

/** Escolhe entre o início das APIs e a página de uma delas, pela instância ou pelo modelo importado. */
export function ApiScreen({ instanceId, definitionId }: { instanceId?: string | null; definitionId?: string }) {
  useAuthNotice();
  const apis = useRestApis();
  if (!instanceId && !definitionId) return <ApiHome apis={apis} />;

  const group = apis.groups?.find((item) => (definitionId ? item.definitionId === definitionId : item.instances.some((instance) => instance.id === instanceId)));
  if (group && !apis.error) return <ApiStreet key={group.key} apis={apis} group={group} focusId={instanceId} />;
  return (
    <>
      <PageHeader title="API" back={{ label: 'APIs', href: '/endpoints' }} />
      {apis.error ? <ErrorState message={apis.error} onRetry={() => void apis.reload()} />
        : !apis.groups ? <StreetSkeleton />
        : <EmptyState icon={SearchX} title="Esta API não está mais aqui" description="Ela pode ter sido excluída. Volte à lista e escolha outra."
            action={<Button variant="outline" asChild><Link href="/endpoints">Ver APIs</Link></Button>} />}
    </>
  );
}
