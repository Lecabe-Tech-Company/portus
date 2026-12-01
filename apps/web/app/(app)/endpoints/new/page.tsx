'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { RestEndpointForm } from '@/components/rest-endpoint-form';
import { Skeleton } from '@/components/ui/skeleton';

function NewEndpointInner() {
  const router = useRouter();
  const params = useSearchParams();
  const serviceId = params.get('serviceId');

  return (
    <>
      <PageHeader
        title="Criar endpoint"
        breadcrumbs={[
          { label: 'APIs', href: '/endpoints' },
          { label: 'Criar endpoint' },
        ]}
        description="Configure método, URL, parâmetros, cabeçalhos protegidos, chamadas prévias/posteriores e schemas."
      />
      <RestEndpointForm
        defaultServiceId={serviceId}
        onSaved={(ep) => router.push(`/endpoints/${ep.id}`)}
      />
    </>
  );
}

export default function NewRestEndpointPage() {
  return (
    <Suspense fallback={<Skeleton className="h-96 w-full" />}>
      <NewEndpointInner />
    </Suspense>
  );
}
