'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { RestEndpointForm } from '@/components/rest-endpoint-form';
import { FormSkeleton } from '@/components/rest-endpoint/form-skeleton';

function NewEndpoint() {
  const router = useRouter();
  const serviceId = useSearchParams().get('serviceId');
  return (
    <>
      <PageHeader title="Novo endpoint" description="Endereço, valores, cabeçalhos e o que roda antes e depois." back={{ label: 'APIs', href: `/endpoints${serviceId ? `?api=${serviceId}` : ''}` }} />
      <RestEndpointForm defaultServiceId={serviceId} onSaved={(endpoint) => router.push(`/endpoints/${endpoint.id}`)} />
    </>
  );
}

export default function NewRestEndpointPage() {
  return <Suspense fallback={<FormSkeleton />}><NewEndpoint /></Suspense>;
}
