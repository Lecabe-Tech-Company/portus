'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { ArrowUpRight, Download, Layers, SearchX } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { ApiMark, Awning, awningColor } from '@/components/rest-apis/awning';
import { fold, plural, shortUrl } from '@/components/rest-apis/model';
import styles from '@/components/rest-apis/street.module.css';
import { Button } from '@/components/ui/button';
import { SearchField } from '@/components/ui/search-field';
import { Skeleton } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import { officialApiAuthLabels, type OfficialRestApi, type RestApiDefinitionSummary } from '@/lib/types';

const BACK = { label: 'Marketplace', href: '/catalog?tipo=rest' };

/** O que a pessoa precisa ter em mãos, no lugar onde depois ficará a fachada da instância. */
function Requirements({ model }: { model: OfficialRestApi }) {
  return (
    <section aria-label="O que você precisa" className="flex min-w-0 flex-col">
      <Awning color={awningColor(0)} />
      <div className={`${styles.door} gap-4`}>
        <h3 className="display text-[20px] leading-7 text-[var(--title)]">O que você precisa</h3>
        <p className="text-[14px] leading-5 text-[var(--text)] [overflow-wrap:anywhere]">{model.setup}</p>
        <dl className="grid w-full gap-3 text-[13px] leading-5">
          <div><dt className="text-[var(--muted)]">Autenticação</dt><dd className="font-[475]">{officialApiAuthLabels[model.authentication]}</dd></div>
          {model.baseUrl && <div><dt className="text-[var(--muted)]">Endereço</dt><dd className="font-mono text-[12px] [overflow-wrap:anywhere]">{shortUrl(model.baseUrl)}</dd></div>}
        </dl>
        <a href={model.docsUrl} target="_blank" rel="noreferrer" className="mt-auto inline-flex min-h-8 items-center gap-1 text-[13px] font-[475] text-[var(--accent-strong)] underline-offset-4 hover:underline max-lg:min-h-10">
          Documentação oficial <ArrowUpRight className="size-4" aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}

function CatalogSkeleton() {
  return (
    <div role="status" aria-label="Carregando" className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(320px,440px)]">
      <div className="grid gap-4"><Skeleton className="size-10" /><Skeleton className="h-10 w-56" />{Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-10" />)}</div>
      <Skeleton className="h-80 rounded-[var(--radius-tile)]" />
    </div>
  );
}

/** Modelo pronto do Plugway antes de importar: o que ele traz e o que pede. */
export default function RestApiCatalogDetail({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  const catalog = useApi<OfficialRestApi[]>('/rest-endpoints/import/official');
  const definitions = useApi<RestApiDefinitionSummary[]>('/rest-api-definitions');
  const [query, setQuery] = useState('');
  const model = catalog.data?.find((item) => item.slug === slug);
  const saved = model && definitions.data?.find((item) => item.slug === model.slug && item.sourceFormat === 'official-rest' && item.docsUrl === model.docsUrl);
  const term = fold(query);
  const operations = model?.operations.filter(({ name, path }) => fold(`${name} ${path}`).includes(term)) ?? [];

  return (
    <MotionConfig reducedMotion="user">
      <PageHeader title={model?.name ?? 'Modelo de API'} description={model?.summary} back={BACK}
        search={model && <SearchField label={`Buscar endpoint em ${model.name}`} value={query} onChange={setQuery} shortcut />}>
        {saved
          ? <Button asChild><Link href={`/endpoints/definitions/${saved.id}`}><Layers aria-hidden="true" /> Abrir API</Link></Button>
          : model && <Button asChild><Link href={`/endpoints/import?preset=${encodeURIComponent(model.slug)}`}><Download aria-hidden="true" /> Importar API</Link></Button>}
      </PageHeader>
      {catalog.loading && <CatalogSkeleton />}
      {catalog.error && <ErrorState message={catalog.error} onRetry={catalog.reload} />}
      {catalog.data && !model && <EmptyState icon={SearchX} title="Este modelo não está no catálogo" description="Ele pode ter mudado de nome." action={<Button variant="outline" asChild><Link href={BACK.href}>Ver modelos</Link></Button>} />}
      {model && (
        <div className="-mx-2 grid min-h-0 flex-1 content-start gap-x-12 gap-y-8 overflow-y-auto px-2 pb-2 pt-2 [scrollbar-width:thin] max-lg:flex-none max-lg:overflow-visible lg:grid-cols-[minmax(0,1040px)_minmax(320px,440px)]">
          <div className="min-w-0">
            <ApiMark name={model.name} />
            <h2 className="mt-4 text-[40px] leading-12 text-[var(--title)] [overflow-wrap:anywhere] max-sm:text-[32px] max-sm:leading-10">{model.name}</h2>
            <p className="mt-1 text-[14px] leading-5">{model.summary} {plural(model.operations.length, 'endpoint', 'endpoints')} em {model.category}. Oficial do Plugway.</p>
            <ul className="mt-6" aria-label="Endpoints">
              {operations.map((operation) => (
                <li key={operation.id} className="flex min-h-14 items-center gap-3 border-t border-[var(--border)] py-2">
                  <span className="w-14 shrink-0 font-mono text-[12px] text-[var(--muted)]">{operation.method}</span>
                  <div className="min-w-0">
                    <p className="text-[14px] font-[475] leading-5 text-[var(--title)] [overflow-wrap:anywhere]">{operation.name}</p>
                    <code className="block font-mono text-[11px] leading-4 text-[var(--muted)] [overflow-wrap:anywhere]">{operation.path}</code>
                  </div>
                </li>
              ))}
            </ul>
            {!operations.length && <p className="border-t border-[var(--border)] py-4 text-[13px] text-[var(--muted)]">Nada encontrado para “{query.trim()}”.</p>}
          </div>
          <Requirements model={model} />
        </div>
      )}
    </MotionConfig>
  );
}
