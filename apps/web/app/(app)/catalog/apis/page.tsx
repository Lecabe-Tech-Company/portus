'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowRight, BookOpen, Search } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { SkeletonRows } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import { officialApiAuthLabels, type OfficialRestApi } from '@/lib/types';

function fold(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

export default function RestApiCatalogPage() {
  const catalog = useApi<OfficialRestApi[]>('/rest-endpoints/import/official');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const apis = catalog.data ?? [];
  const categories = [...new Set(apis.map((api) => api.category))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const terms = fold(query).split(/\s+/).filter(Boolean);
  const filtered = apis.filter((api) => {
    const endpointText = api.operations.flatMap(({ name, path }) => [name, path]);
    const content = fold([api.name, api.slug, api.category, api.summary, officialApiAuthLabels[api.authentication], ...endpointText].join(' '));
    return (!category || api.category === category) && terms.every((term) => content.includes(term));
  }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  return (
    <div className="min-w-0">
      <PageHeader title="Catálogo de APIs" description="Encontre APIs oficiais, consulte seus endpoints e escolha o que importar para o seu workspace.">
        <Button asChild variant="outline"><Link href="/endpoints">Minhas APIs <ArrowRight /></Link></Button>
      </PageHeader>

      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative min-w-0 flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" aria-hidden />
          <Input type="search" aria-label="Buscar API" placeholder="Busque por API ou endpoint" className="pl-9" value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
        <SearchSelect aria-label="Categoria" className="w-full sm:w-48" value={category} onValueChange={setCategory}>
          <option value="">Todas as categorias</option>
          {categories.map((name) => <option key={name} value={name}>{name}</option>)}
        </SearchSelect>
      </div>

      {catalog.error && <ErrorState message={catalog.error} onRetry={catalog.reload} />}
      {catalog.loading && <SkeletonRows count={5} rowHeight={58} />}
      {!catalog.loading && !catalog.error && (
        <>
          <p role="status" className="mb-2 text-xs text-[var(--muted)]">{filtered.length === 1 ? '1 API' : `${filtered.length} APIs`}</p>
          {filtered.length === 0 ? (
            <EmptyState icon={BookOpen} title="Nenhuma API encontrada" description="Busque por outro termo ou escolha outra categoria."
              action={<Button variant="outline" onClick={() => { setQuery(''); setCategory(''); }}>Limpar filtros</Button>} />
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,260px),1fr))] gap-3">
              {filtered.map((api) => (
                <li key={api.slug}>
                  <Link href={`/catalog/apis/${api.slug}`} aria-label={`Ver API ${api.name}`}
                    className="group flex h-full min-w-0 flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] p-4 transition-colors hover:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="secondary">{api.category}</Badge>
                      <Badge variant="outline">{officialApiAuthLabels[api.authentication]}</Badge>
                    </div>
                    <div className="min-w-0 flex-1">
                      <h2 className="break-words text-[15px] font-semibold text-[var(--title)]">{api.name}</h2>
                      <p className="mt-1 text-sm leading-relaxed text-[var(--muted)]">{api.summary}</p>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] pt-3 text-xs">
                      <span className="text-[var(--muted)]">{api.operations.length === 1 ? '1 endpoint' : `${api.operations.length} endpoints`}</span>
                      <span className="inline-flex items-center gap-1.5 font-medium text-[var(--accent)]">Ver API <ArrowRight className="size-3.5" aria-hidden /></span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
