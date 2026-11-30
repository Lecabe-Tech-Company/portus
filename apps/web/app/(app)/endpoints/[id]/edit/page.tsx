'use client';

import { use } from 'react';
import { useRouter } from 'next/navigation';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { RestEndpointForm } from '@/components/rest-endpoint-form';
import { Skeleton } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import type { RestEndpointDetail } from '@/lib/types';

export default function EditRestEndpointPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const epApi = useApi<RestEndpointDetail>(`/rest-endpoints/${id}`);

  if (epApi.error) return <ErrorState message={epApi.error} onRetry={epApi.reload} />;
  if (epApi.loading || !epApi.data) return <Skeleton className="h-96 w-full" />;

  const ep = epApi.data;

  return (
    <>
      <PageHeader
        title={`Editar ${ep.name}`}
        breadcrumbs={[
          { label: 'APIs', href: '/endpoints' },
          ep.service
            ? { label: ep.service.name, href: `/endpoints/services/${ep.service.id}` }
            : { label: 'Sem API vinculada', href: '/endpoints/services/unassigned' },
          { label: ep.name, href: `/endpoints/${ep.id}` },
          { label: 'Editar' },
        ]}
        description="Ajuste URL, parâmetros, cabeçalhos, chamadas prévias/posteriores e schemas deste endpoint."
      />
      <RestEndpointForm
        initial={ep}
        onSaved={(saved) => {
          router.push(`/endpoints/${saved.id}`);
        }}
      />
    </>
  );
}
