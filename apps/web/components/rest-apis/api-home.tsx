'use client';

import Link from 'next/link';
import { useState } from 'react';
import { BookOpen, Download, FolderPlus, MoreHorizontal, Plus, SearchX, Webhook } from 'lucide-react';
import { AnimatePresence, MotionConfig } from 'motion/react';
import { useRouter } from 'next/navigation';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { RestServiceDialog } from '@/components/rest-service-dialog';
import { Button, IconButton } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { LoadMore } from '@/components/ui/load-more';
import { SearchField } from '@/components/ui/search-field';
import { Skeleton } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import type { OfficialRestApi } from '@/lib/types';
import { useInfinite } from '@/lib/use-infinite';
import { ApiBlock } from './api-block';
import { ConnectorNotice } from './connector-notice';
import { EndpointResults } from './endpoint-results';
import { endpointMatches, fold, type ApiGroup } from './model';
import { ModelTile } from './model-tile';
import type { RestApis } from './use-rest-apis';

/** Com poucas APIs, sobra espaço para sugerir modelos prontos. */
const FEW_APIS = 4;
const SUGGESTIONS = 6;

function HomeSkeleton() {
  return (
    <div role="status" aria-label="Carregando" className="flex flex-wrap gap-x-12 gap-y-8">
      {[3, 1, 1, 2].map((shops, index) => (
        <div key={index} style={{ flex: `${shops} 1 ${shops * 224}px`, maxWidth: shops * 360 }}>
          <div className="mb-4 flex items-center gap-3"><Skeleton className="size-10" /><Skeleton className="h-6 w-32" /></div>
          <div className="flex gap-4">{Array.from({ length: shops }, (_, shop) => <Skeleton key={shop} className="h-40 flex-1 rounded-[var(--radius-tile)]" />)}</div>
        </div>
      ))}
    </div>
  );
}

function MoreActions({ onCreate }: { onCreate: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><IconButton variant="outline" aria-label="Mais ações"><MoreHorizontal /></IconButton></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onCreate}><FolderPlus /> Criar API sem importar</DropdownMenuItem>
        <DropdownMenuItem asChild><Link href="/endpoints/new"><Plus /> Novo endpoint</Link></DropdownMenuItem>
        <DropdownMenuItem asChild><Link href="/catalog/apis"><BookOpen /> Ver modelos prontos</Link></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Suggestions({ groups }: { groups: ApiGroup[] }) {
  const models = useApi<OfficialRestApi[]>('/rest-endpoints/import/official');
  const known = new Set(groups.map((group) => fold(group.name)));
  const list = (models.data ?? []).filter((model) => !known.has(fold(model.name))).slice(0, SUGGESTIONS);
  if (!list.length) return null;
  return (
    <section aria-label="Modelos prontos" className="mt-8">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-[16px] leading-6 text-[var(--title)]">Modelos prontos para trazer</h2>
        <Link href="/catalog/apis" className="text-[13px] font-[475] text-[var(--accent-strong)] hover:underline">Ver todos</Link>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:gap-4 md:grid-cols-3 2xl:grid-cols-6">{list.map((model) => <ModelTile key={model.slug} model={model} />)}</div>
    </section>
  );
}

const matches = (group: ApiGroup, term: string) => fold([
  group.name, group.description, ...group.instances.flatMap(({ label, service }) => [label, service?.slug, service?.baseUrl]),
].join(' ')).includes(term);

/** Início das APIs: uma rua de quarteirões, cada API com as fachadas das suas instâncias. */
export function ApiHome({ apis }: { apis: RestApis }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const { groups, usage, rest, error, reload } = apis;
  /** A página da API lê as mesmas listas: elas precisam conhecer a API nova antes de abrir. */
  const openCreated = async (id: string) => {
    await reload();
    router.push(`/endpoints?api=${id}`);
  };
  const term = fold(query);
  const shown = (groups ?? []).filter((group) => !term || matches(group, term));
  const { visible, hasMore, showMore, endRef } = useInfinite(shown, { size: 12, resetKey: term });
  const empty = groups?.length === 0;
  const noEndpoint = Boolean(term) && !groups?.some((group) => group.instances.some((instance) => instance.endpoints.some((endpoint) => endpointMatches(endpoint, term))));

  return (
    <MotionConfig reducedMotion="user">
      <PageHeader title="APIs" description="Cada API reúne as instâncias e os endpoints que os agentes podem chamar."
        search={empty ? undefined : <SearchField label="Buscar API ou endpoint" value={query} onChange={setQuery} shortcut />}>
        <Button asChild><Link href="/endpoints/import"><Download /> Importar API</Link></Button>
        <MoreActions onCreate={() => setCreating(true)} />
      </PageHeader>

      {error && <ErrorState message={error} onRetry={() => void reload()} />}
      {!error && !groups && <HomeSkeleton />}
      {!error && groups && (
        <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pt-2 [scrollbar-width:thin] max-lg:flex-none max-lg:overflow-visible">
          {!empty && rest.activateHref && <ConnectorNotice href={rest.activateHref} />}
          {empty && (
            <EmptyState icon={Webhook} title="Nenhuma API ainda" description="Importe uma API uma vez e crie uma instância para cada conta ou loja, com endereço e credenciais próprios."
              action={<Button asChild size="lg"><Link href="/endpoints/import"><Download /> Importar API</Link></Button>} />
          )}
          <div className="flex flex-wrap items-stretch gap-x-12 gap-y-8">
            <AnimatePresence initial={false} mode="popLayout">
              {visible.map((group) => <ApiBlock key={group.key} group={group} usage={usage} />)}
            </AnimatePresence>
          </div>
          {hasMore && <LoadMore ref={endRef} onClick={showMore} />}
          {term && <EndpointResults groups={groups} query={query} />}
          {term && !shown.length && noEndpoint && (
            <EmptyState icon={SearchX} title={`Nada encontrado para “${query.trim()}”`} description="Procure pelo nome da API, da instância, do endpoint ou por um trecho do caminho."
              action={<Button variant="outline" onClick={() => setQuery('')}>Limpar busca</Button>} />
          )}
          {!term && groups.length < FEW_APIS && <Suggestions groups={groups} />}
        </div>
      )}

      <RestServiceDialog open={creating} onOpenChange={setCreating} onSaved={(service) => void openCreated(service.id)} />
    </MotionConfig>
  );
}
