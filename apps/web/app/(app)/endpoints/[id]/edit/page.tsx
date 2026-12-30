'use client';

import { use } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { RestEndpointForm } from '@/components/rest-endpoint-form';
import { FormSkeleton } from '@/components/rest-endpoint/form-skeleton';
import { useApi } from '@/lib/hooks';
import type { RestEndpointDetail } from '@/lib/types';

/** `?aba=` abre direto na parte pedida, como "fluxo" ou "valores". */
export default function EditRestEndpointPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const tab = useSearchParams().get('aba');
  const endpoint = useApi<RestEndpointDetail>(`/rest-endpoints/${id}`);
  return (
    <>
      <PageHeader title="Editar endpoint" description="Endereço, valores, cabeçalhos e o que roda antes e depois." back={{ label: endpoint.data?.name ?? 'Endpoint', href: `/endpoints/${id}` }} />
      {endpoint.error ? <ErrorState message={endpoint.error} onRetry={endpoint.reload} />
        : endpoint.data ? <RestEndpointForm initial={endpoint.data} defaultTab={tab} onSaved={(saved) => router.push(`/endpoints/${saved.id}`)} />
        : <FormSkeleton />}
    </>
  );
}
