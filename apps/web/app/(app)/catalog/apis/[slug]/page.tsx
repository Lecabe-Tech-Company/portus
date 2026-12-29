'use client';

import Link from 'next/link';
import { use } from 'react';
import { ArrowUpRight, Download, Layers } from 'lucide-react';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Panel, PanelHead } from '@/components/panel';
import { HttpMethodBadge } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SkeletonRows } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import { officialApiAuthLabels, type OfficialRestApi, type RestApiDefinitionSummary } from '@/lib/types';

export default function RestApiCatalogDetail({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const catalog = useApi<OfficialRestApi[]>('/rest-endpoints/import/official');
  const definitions = useApi<RestApiDefinitionSummary[]>('/rest-api-definitions');
  const api = catalog.data?.find((item) => item.slug === slug);
  const saved = api && definitions.data?.find(item =>
    item.slug === api.slug && item.sourceFormat === 'official-rest' && item.docsUrl === api.docsUrl);

  return (
    <div className="min-w-0">
      <PageHeader title={api?.name ?? 'API oficial'} description={api?.summary}
        breadcrumbs={[{ label: 'Marketplace', href: '/catalog?tipo=rest' }, { label: api?.name ?? 'API oficial' }]}>
        {saved ? (
          <Button asChild><Link href={`/endpoints/definitions/${saved.id}`}><Layers /> Abrir configuração</Link></Button>
        ) : api && (
          <Button asChild><Link href={`/endpoints/import?preset=${encodeURIComponent(api.slug)}`}><Download /> Importar API</Link></Button>
        )}
      </PageHeader>
      {catalog.loading && <SkeletonRows count={4} rowHeight={50} />}
      {catalog.error && <ErrorState message={catalog.error} onRetry={catalog.reload} />}
      {!catalog.loading && !catalog.error && !api && <ErrorState message="Esta API não foi encontrada no catálogo." />}
      {api && (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(250px,1fr)] lg:items-start">
          <Panel className="min-w-0">
            <PanelHead title={`Endpoints (${api.operations.length})`} />
            <ul className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
              {api.operations.map((operation) => (
                <li key={operation.id} className="flex min-w-0 items-start gap-3 px-4 py-3">
                  <HttpMethodBadge method={operation.method} />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--title)]">{operation.name}</p>
                    <code className="mt-0.5 block break-all text-xs text-[var(--muted)]">{operation.path}</code>
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel className="min-w-0">
            <PanelHead title="Configuração" />
            <div className="grid min-w-0 gap-3 px-4 pb-4 text-sm">
              <div className="flex flex-wrap gap-1.5">
                <Badge variant="secondary">API REST</Badge>
                <Badge variant="highlight">Oficial do Plugway</Badge>
                <Badge variant="outline">{api.category}</Badge>
                <Badge variant="outline">{officialApiAuthLabels[api.authentication]}</Badge>
              </div>
              <p className="leading-relaxed text-[var(--muted)]">{api.setup}</p>
              {api.baseUrl && <div className="grid gap-1 text-xs"><span className="font-medium text-[var(--title)]">URL base</span><code className="break-all text-[var(--muted)]">{api.baseUrl}</code></div>}
              <a href={api.docsUrl} target="_blank" rel="noreferrer" className="inline-flex w-fit items-center gap-1.5 font-medium text-[var(--accent-strong)] underline underline-offset-4">
                Documentação oficial <ArrowUpRight className="size-3.5" aria-hidden />
              </a>
            </div>
          </Panel>
        </div>
      )}
    </div>
  );
}
