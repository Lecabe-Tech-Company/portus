'use client';

import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { RestEndpointForm } from '@/components/rest-endpoint-form';

export default function NewEndpointPage() {
  const router = useRouter();
  return (
    <>
      <PageHeader
        title="Novo endpoint REST"
        description="Configure a URL, o mapeamento de parâmetros, os cabeçalhos padrões e os schemas de entrada e saída."
        back={{ label: 'Endpoints REST', href: '/endpoints' }}
      />
      <RestEndpointForm onSaved={(ep) => router.push(`/endpoints/${ep.id}`)} />
    </>
  );
}
