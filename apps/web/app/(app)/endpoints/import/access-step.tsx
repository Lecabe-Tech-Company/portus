'use client';

import Link from 'next/link';
import { Eye, PenLine } from 'lucide-react';
import { ErrorState } from '@/components/empty-state';
import { ConnectorNotice } from '@/components/rest-apis/connector-notice';
import { instanceLabel, isReadOperation, plural } from '@/components/rest-apis/model';
import { useEndpointActions } from '@/components/rest-apis/use-endpoint-actions';
import { useRestConnector } from '@/components/rest-apis/use-rest-apis';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { useApi } from '@/lib/hooks';
import type { RestEndpointSummary } from '@/lib/types';
import type { CreatedInstance } from './instances-step';
import { StepFrame } from './step-frame';

const KINDS = [
  { label: 'Ler e consultar', icon: Eye, read: true },
  { label: 'Criar e alterar', icon: PenLine, read: false },
];

/** Etapa 4: os endpoints nascem desligados; aqui se decide o que os agentes já podem chamar em cada instância. */
export function AccessStep({ api, created }: { api: { id: string; name: string }; created: CreatedInstance[] }) {
  const endpoints = useApi<RestEndpointSummary[]>('/rest-endpoints');
  const actions = useEndpointActions({ setEndpoints: endpoints.setData, reload: endpoints.reload });
  const { activateHref } = useRestConnector();
  return (
    <StepFrame title={created.length > 1 ? `${created.length} instâncias criadas` : `${instanceLabel(created[0]?.service.name ?? '', api.name)} criada`}
      lead="Os endpoints começam desligados. Ligue o que os agentes já podem chamar."
      footer={(
        <>
          <Button size="lg" asChild><Link href={`/endpoints/definitions/${api.id}`}>Abrir {api.name}</Link></Button>
          <Button size="lg" variant="outline" asChild><Link href="/credentials">Escolher quem usa</Link></Button>
        </>
      )}>
      <div className="max-w-[880px]">
        {activateHref && <ConnectorNotice href={activateHref} />}
        {endpoints.error && <ErrorState message={endpoints.error} onRetry={endpoints.reload} />}
        {endpoints.loading && <Skeleton className="h-28" />}
        {endpoints.data && created.map(({ service }) => {
          const own = endpoints.data!.filter((endpoint) => endpoint.serviceId === service.id);
          return (
            <section key={service.id} aria-label={service.name} className="mb-6">
              <h3 className="text-[14px] font-semibold leading-5 text-[var(--title)]">{instanceLabel(service.name, api.name)}</h3>
              <ul className="mt-2">
                {KINDS.map(({ label, icon: Icon, read }) => {
                  const list = own.filter((endpoint) => isReadOperation(endpoint) === read);
                  const active = list.filter((endpoint) => endpoint.enabled).length;
                  return list.length > 0 && (
                    <li key={label} className="flex min-h-12 items-center gap-3 border-t border-[var(--border)] px-1 text-[14px]">
                      <Icon className="size-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                      <span className="min-w-0 flex-1 text-[var(--title)]">{label} <span className="ml-1 text-[13px] text-[var(--muted)]">{plural(list.length, 'endpoint', 'endpoints')}</span></span>
                      <Switch aria-label={`${label} em ${service.name}`} checked={active === list.length ? true : active ? 'mixed' : false} disabled={list.some((endpoint) => actions.busy.has(endpoint.id))}
                        onCheckedChange={(on) => void actions.setEnabled(list, on)} />
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </StepFrame>
  );
}
