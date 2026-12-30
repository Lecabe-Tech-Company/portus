'use client';

import { use } from 'react';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { useAuthNotice } from '@/components/rest-apis/use-auth-notice';
import { InstanceHeaders } from '@/components/rest-auth/instance-headers';
import { RestServiceAuthForm } from '@/components/rest-service-auth-form';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useApi } from '@/lib/hooks';
import type { RestEndpointSummary, RestServiceSummary } from '@/lib/types';

const SCROLL = '-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-4 [scrollbar-width:thin]';

function AuthSkeleton() {
  return (
    <div role="status" aria-label="Carregando" className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(260px,320px)_minmax(0,880px)]">
      <div className="grid content-start gap-2">{Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-14" />)}</div>
      <div className="grid content-start gap-4"><Skeleton className="h-20 rounded-[var(--radius-card)]" /><Skeleton className="h-12" /><Skeleton className="h-12" /></div>
    </div>
  );
}

/** Credenciais de uma API. Instâncias de um modelo têm também os próprios cabeçalhos; as duas abas ficam montadas para não perder o que foi digitado. */
function Credentials({ service, endpoints, reload }: { service: RestServiceSummary; endpoints: RestEndpointSummary[]; reload: () => void }) {
  const form = <RestServiceAuthForm service={service} endpoints={service.definitionId ? endpoints.filter((endpoint) => endpoint.serviceId === service.id) : endpoints} onSaved={reload} />;
  if (!service.definitionId) return <div className={SCROLL}>{form}</div>;
  const usesToken = Boolean(service.auth && service.auth.type !== 'none');
  const saved = service.instanceHeaders?.length ?? 0;
  return (
    <Tabs defaultValue={usesToken ? 'token' : 'headers'} className="flex min-h-0 flex-1 flex-col">
      <TabsList aria-label="Credenciais" className="shrink-0">
        <TabsTrigger value="headers">Cabeçalhos {saved > 0 && <span className="tabular text-[12px]">{saved}</span>}</TabsTrigger>
        <TabsTrigger value="token">Token</TabsTrigger>
      </TabsList>
      <div className={`${SCROLL} pt-6`}>
        <TabsContent value="headers" forceMount className="data-[state=inactive]:hidden"><InstanceHeaders service={service} onSaved={reload} /></TabsContent>
        <TabsContent value="token" forceMount className="data-[state=inactive]:hidden">{form}</TabsContent>
      </div>
    </Tabs>
  );
}

export default function ApiServiceAuthPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  useAuthNotice();
  const service = useApi<RestServiceSummary>(`/rest-services/${id}`);
  const endpoints = useApi<RestEndpointSummary[]>('/rest-endpoints');
  const error = service.error ?? endpoints.error;
  return (
    <>
      <PageHeader title="Credenciais" description="Como o Plugway se identifica nesta API." back={{ label: service.data?.name ?? 'APIs', href: service.data ? `/endpoints?api=${id}` : '/endpoints' }} />
      {error ? <ErrorState message={error} onRetry={() => { void service.reload(); void endpoints.reload(); }} />
        : service.data && endpoints.data ? <Credentials key={id} service={service.data} endpoints={endpoints.data} reload={() => void service.reload()} />
        : <AuthSkeleton />}
    </>
  );
}
