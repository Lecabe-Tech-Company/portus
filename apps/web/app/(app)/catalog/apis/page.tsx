'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Download, SearchX } from 'lucide-react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { fold, plural } from '@/components/rest-apis/model';
import { ModelTile } from '@/components/rest-apis/model-tile';
import { Button } from '@/components/ui/button';
import { LoadMore } from '@/components/ui/load-more';
import { SearchField } from '@/components/ui/search-field';
import { Skeleton } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import type { OfficialRestApi } from '@/lib/types';
import { useInfinite } from '@/lib/use-infinite';

const GRID = 'grid grid-cols-2 gap-2 sm:gap-4 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-6';

/** Um modelo casa pelo nome, pela área ou por um endpoint, inclusive um trecho do caminho. */
const matches = (model: OfficialRestApi, term: string) =>
  fold([model.name, model.summary, model.category, ...model.operations.flatMap(({ name, path }) => [name, path])].join(' ')).includes(term);

/** Modelos de API que o Plugway já traz prontos para importar. */
export default function ApiModelsPage() {
  const { data, error, loading, reload } = useApi<OfficialRestApi[]>('/rest-endpoints/import/official');
  const [query, setQuery] = useState('');
  const term = fold(query);
  const found = (data ?? []).filter((model) => !term || matches(model, term));
  const { visible, hasMore, showMore, endRef } = useInfinite(found, { size: 24, resetKey: term });

  return (
    <MotionConfig reducedMotion="user">
      <PageHeader title="Modelos prontos" back={{ label: 'APIs', href: '/endpoints' }} description="APIs que o Plugway já conhece. Escolha uma para ver os endpoints e importar."
        search={<SearchField label="Buscar API ou endpoint" value={query} onChange={setQuery} shortcut />}>
        <Button asChild variant="outline"><Link href="/endpoints/import"><Download aria-hidden="true" /> Importar outra API</Link></Button>
      </PageHeader>
      {error && <ErrorState message={error} onRetry={reload} />}
      {loading && <div role="status" aria-label="Carregando" className={GRID}>{Array.from({ length: 8 }, (_, index) => <Skeleton key={index} className="h-32 rounded-[var(--radius-tile)]" />)}</div>}
      {data && (
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-2 [scrollbar-width:thin] max-lg:flex-none max-lg:overflow-visible">
          <ul aria-label="Modelos prontos" className={GRID}>
            <AnimatePresence initial={false} mode="popLayout">
              {visible.map((model) => (
                <motion.li key={model.slug} layout="position" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ duration: 0.2 }} className="flex min-w-0">
                  <ModelTile model={model} href={`/catalog/apis/${model.slug}`} note={`${plural(model.operations.length, 'endpoint', 'endpoints')} de ${model.category}`} />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          {hasMore && <LoadMore ref={endRef} onClick={showMore} />}
          {!found.length && (
            <EmptyState icon={SearchX} title={term ? `Nada encontrado para “${query.trim()}”` : 'Nenhum modelo por aqui'} description="Você pode trazer qualquer API com o arquivo OpenAPI, a coleção do Postman ou o endereço da documentação."
              action={<Button asChild><Link href="/endpoints/import">Importar API</Link></Button>} />
          )}
        </div>
      )}
    </MotionConfig>
  );
}
