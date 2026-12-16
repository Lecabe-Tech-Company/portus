'use client';

import Link from 'next/link';
import { use, useEffect } from 'react';
import { Layers } from 'lucide-react';
import { toast } from 'react-toastify';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { RestServiceAuthForm } from '@/components/rest-service-auth-form';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import { oauthReason } from '@/lib/api';
import type { RestEndpointSummary, RestServiceSummary } from '@/lib/types';

export default function ApiServiceAuthPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);

  const serviceApi = useApi<RestServiceSummary>(`/rest-services/${id}`);
  const endpointsApi = useApi<RestEndpointSummary[]>('/rest-endpoints');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const qs = new URLSearchParams(window.location.search);
    const result = qs.get('serviceAuth');
    if (!result) return;
    if (result === 'ok') {
      toast.success('Conta OAuth da API conectada com sucesso!');
    } else if (result === 'error') {
      const reason = oauthReason(qs.get('reason'));
      toast.error(`Falha ao conectar OAuth da API: ${reason}`, { autoClose: 12000 });
    }
    qs.delete('serviceAuth');
    qs.delete('reason');
    const nextSearch = qs.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`);
  }, []);

  const loading = serviceApi.loading || endpointsApi.loading;
  const error = serviceApi.error ?? endpointsApi.error;

  if (error) {
    return (
      <ErrorState
        message={error}
        onRetry={() => {
          void serviceApi.reload();
          void endpointsApi.reload();
        }}
      />
    );
  }

  if (loading || !serviceApi.data) {
    return (
      <div className="grid max-w-4xl gap-5">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const service = serviceApi.data;
  const endpoints = endpointsApi.data ?? [];

  return (
    <>
      <PageHeader
        title="Autenticação da API"
        breadcrumbs={[
          { label: 'APIs', href: '/endpoints' },
          { label: service.name, href: `/endpoints?api=${service.id}` },
          { label: 'Autenticação' },
        ]}
        description="Configure um Bearer Token fixo, OAuth 2.0 ou um endpoint de geração de token uma única vez. Todos os endpoints que herdam a autenticação da API compartilham esse token."
      >
        <Button variant="outline" asChild>
          <Link href={`/endpoints?api=${service.id}`}>
            <Layers className="h-3.5 w-3.5" /> Ver endpoints ({service.endpointCount})
          </Link>
        </Button>
      </PageHeader>

      <RestServiceAuthForm
        service={service}
        endpoints={endpoints}
        backHref={`/endpoints?api=${service.id}`}
        onSaved={() => {
          void serviceApi.reload();
        }}
      />
    </>
  );
}
