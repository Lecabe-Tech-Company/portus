'use client';

import Link from 'next/link';
import { ArrowRight, Download, Layers } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { SkeletonRows } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import type { RestApiDefinitionSummary } from '@/lib/types';

export default function ApiDefinitionsPage() {
  const definitions = useApi<RestApiDefinitionSummary[]>('/rest-api-definitions');

  return (
    <>
      <PageHeader title="Configurações de APIs" breadcrumbs={[{ label: 'APIs', href: '/endpoints' }, { label: 'Configurações' }]}>
        <Button asChild><Link href="/endpoints/import"><Download /> Importar API</Link></Button>
      </PageHeader>
      {definitions.error && <ErrorState message={definitions.error} onRetry={definitions.reload} />}
      {definitions.loading && <SkeletonRows count={4} rowHeight={64} />}
      {definitions.data?.length === 0 && <EmptyState icon={Layers} title="Nenhuma configuração importada" description="Importe uma API para criar instâncias com contas diferentes." />}
      {!!definitions.data?.length && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {definitions.data.map(definition => (
            <li className="flex min-w-0 flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4" key={definition.id}>
              <h2 className="break-words text-base font-semibold">{definition.name}</h2>
              {definition.description && <p className="flex-1 text-sm text-[var(--muted)]">{definition.description}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                <span className="text-xs text-[var(--muted)]">{definition.instanceCount} {definition.instanceCount === 1 ? 'instância' : 'instâncias'}</span>
                <Button asChild variant="outline" size="sm"><Link href={`/endpoints/definitions/${definition.id}`}>Ver configuração <ArrowRight /></Link></Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
