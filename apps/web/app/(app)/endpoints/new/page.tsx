'use client';

import { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { RestEndpointForm } from '@/components/rest-endpoint-form';

function NewEndpointContent() {
  const router = useRouter();
  const params = useSearchParams();
  const serviceId = params.get('serviceId');
  return <RestEndpointForm defaultServiceId={serviceId} onSaved={(ep) => router.push(`/endpoints/${ep.id}`)} />;
}

export default function NewEndpointPage() {
  return (
    <>
      <PageHeader
        title="Novo endpoint REST"
        description="Configure o serviço (app), a URL, o mapeamento de parâmetros, os cabeçalhos padrões e os schemas de entrada e saída."
        back={{ label: 'Endpoints REST', href: '/endpoints' }}
      />
      <Suspense fallback={null}>
        <NewEndpointContent />
      </Suspense>
    </>
  );
}
