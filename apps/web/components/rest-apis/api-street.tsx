'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, MoreHorizontal, Plus } from 'lucide-react';
import { AnimatePresence, MotionConfig } from 'motion/react';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/page-header';
import { RestServiceDialog } from '@/components/rest-service-dialog';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { LoadMore } from '@/components/ui/load-more';
import { SearchField } from '@/components/ui/search-field';
import { Segment } from '@/components/ui/segment';
import { useApi } from '@/lib/hooks';
import type { RestApiDefinitionDetail, RestServiceSummary } from '@/lib/types';
import { useInfinite } from '@/lib/use-infinite';
import { cn } from '@/lib/utils';
import { ApiMark } from './awning';
import { ConnectorNotice } from './connector-notice';
import { EndpointSheet } from './endpoint-sheet';
import { instanceCalls } from './facade-number';
import { InstancePicker } from './instance-picker';
import { InstanceSheet } from './instance-sheet';
import { buildRows, fold, LOOSE_ID, plural, SOURCE_LABEL, type ApiGroup, type StreetRow } from './model';
import { StreetFacade, StreetLot } from './street-facade';
import { isDraft, StreetFilters, type StreetFilter } from './street-filters';
import { BandRow, EndpointRow, type StreetContext, type StreetMode } from './street-rows';
import styles from './street.module.css';
import { useEndpointActions } from './use-endpoint-actions';
import { useNarrow } from './use-narrow';
import type { RestApis } from './use-rest-apis';

const PAGE = 40;
/** Até aqui a API inteira cabe na vista, então filtros e categorias só atrapalham. */
const SMALL_API = 12;
const CROWD = 5;

type Opened = { kind: 'instance'; id: string } | { kind: 'endpoint'; id: string; instanceId: string };

/** A página de uma API: uma fachada por instância e uma linha por endpoint. */
export function ApiStreet({ apis, group, focusId }: { apis: RestApis; group: ApiGroup; focusId?: string | null }) {
  const router = useRouter();
  const narrow = useNarrow();
  const { usage, rest, reload } = apis;
  const actions = useEndpointActions(apis);
  const [query, setQuery] = useState('');
  const [chosenMode, setChosenMode] = useState<StreetMode>('usage');
  const [filter, setFilter] = useState<StreetFilter>('all');
  const [category, setCategory] = useState('');
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [currentId, setCurrentId] = useState(focusId ?? group.instances[0]?.id ?? '');
  const [opened, setOpened] = useState<Opened | null>(null);
  const [editing, setEditing] = useState<RestServiceSummary | null>(null);

  const { instances } = group;
  const noInstance = instances.length === 0;
  // Sem nenhuma instância, as linhas vêm do modelo importado.
  const model = useApi<RestApiDefinitionDetail>(noInstance && group.definitionId ? `/rest-api-definitions/${group.definitionId}` : null);
  const rows = useMemo(() => buildRows(group, model.data?.operations), [group, model.data]);

  const totals = instances.map((instance) => instanceCalls(instance, usage));
  const hasUsage = totals.some(Boolean);
  const mode = hasUsage ? chosenMode : 'state';
  const callsOf = (row: StreetRow) => [...row.cells.values()].reduce((sum, endpoint) => sum + (usage.get(endpoint.slug)?.calls ?? 0), 0);
  const peak = instances.reduce((top, { endpoints }) => endpoints.reduce((max, { slug }) => Math.max(max, usage.get(slug)?.calls ?? 0), top), 1);

  const term = fold(query);
  const found = rows.filter((row) => (!category || row.category === category)
    && (filter === 'all' || (filter === 'draft' ? isDraft(row) : row.method === filter))
    && (!term || fold([row.name, row.path, ...[...row.cells.values()].flatMap(({ slug, description }) => [slug, description])].join(' ')).includes(term)));
  const grouped = mode === 'state' && !category && found.length > SMALL_API && new Set(found.map((row) => row.category)).size > 1;
  if (mode === 'usage') {
    const calls = new Map(found.map((row) => [row.key, callsOf(row)]));
    found.sort((a, b) => calls.get(b.key)! - calls.get(a.key)! || a.name.localeCompare(b.name, 'pt-BR'));
  } else if (grouped) {
    found.sort((a, b) => a.category.localeCompare(b.category, 'pt-BR') || a.name.localeCompare(b.name, 'pt-BR'));
  }
  const byCategory = new Map<string, StreetRow[]>();
  if (grouped) for (const row of found) byCategory.set(row.category, [...(byCategory.get(row.category) ?? []), row]);
  const { visible, hasMore, showMore, endRef } = useInfinite(found, { size: PAGE, resetKey: [term, filter, category, mode].join('|') });

  // No celular, com mais de duas instâncias, a rua mostra uma por vez.
  const solo = narrow && instances.length > 2;
  const current = instances.find((instance) => instance.id === currentId) ?? instances[0];
  const shown = solo && current ? [current] : instances;
  const crowded = !solo && instances.length >= CROWD;
  const fromModel = group.kind === 'definition';
  const lot = fromModel
    ? { href: `/endpoints/import?definition=${group.definitionId}`, label: noInstance ? 'Criar a primeira instância' : 'Nova instância' }
    : { href: `/endpoints/new${group.key === LOOSE_ID ? '' : `?serviceId=${group.key}`}`, label: 'Novo endpoint' };
  const lotOnStreet = !solo && !crowded;

  const picked = found.filter((row) => chosen.has(row.key));
  const drafts = rows.flatMap((row) => [...row.cells.values()].filter((endpoint) => !endpoint.enabled));
  const context: StreetContext = { mode, crowded, instances: shown, usage, peak, actions, onOpen: (instance, endpoint) => setOpened({ kind: 'endpoint', id: endpoint.id, instanceId: instance.id }) };

  const openedInstance = instances.find((instance) => instance.id === (opened?.kind === 'instance' ? opened.id : opened?.instanceId));
  const openedEndpoint = opened?.kind === 'endpoint' ? openedInstance?.endpoints.find((endpoint) => endpoint.id === opened.id) ?? null : null;
  // As outras instâncias com a mesma operação, para trocar sem fechar o painel.
  const openedRow = openedEndpoint ? rows.find((row) => [...row.cells.values()].includes(openedEndpoint)) : undefined;
  const openedPlaces = openedRow ? instances.filter(({ id }) => openedRow.cells.has(id)).map(({ id, label }) => ({ id, label })) : [];
  const placeName = (label?: string) => (fromModel && label ? `${group.name}, ${label}` : group.name);

  function choose(keys: string[], on: boolean) {
    setChosen((previous) => {
      const next = new Set(previous);
      for (const key of keys) { if (on) next.add(key); else next.delete(key); }
      return next;
    });
  }

  async function afterRemoval() {
    setOpened(null);
    // Some a API inteira quando a última fachada de uma API criada à mão sai.
    if (fromModel) router.replace(group.href);
    else router.replace('/endpoints');
    await reload();
  }

  return (
    <MotionConfig reducedMotion="user">
      <PageHeader title={group.name} description={group.description || undefined} back={{ label: 'APIs', href: '/endpoints' }}
        search={<SearchField label={`Buscar endpoint em ${group.name}`} value={query} onChange={setQuery} shortcut />}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><IconButton variant="outline" aria-label="Mais ações"><MoreHorizontal /></IconButton></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {drafts.length > 0 && <DropdownMenuItem onSelect={() => void actions.setEnabled(drafts, true)}><CheckCircle2 /> Ativar {plural(drafts.length, 'rascunho', 'rascunhos')}</DropdownMenuItem>}
            <DropdownMenuItem asChild><Link href={`/endpoints/new${current?.service ? `?serviceId=${current.id}` : ''}`}><Plus /> Novo endpoint</Link></DropdownMenuItem>
            {group.docsUrl && <DropdownMenuItem asChild><a href={group.docsUrl} target="_blank" rel="noreferrer"><BookOpen /> Documentação da API</a></DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </PageHeader>
      {rest.activateHref && !noInstance && <ConnectorNotice href={rest.activateHref} />}

      <div className="-mx-2 min-h-0 flex-1 overflow-auto pt-2 [scrollbar-width:thin] max-lg:flex-none max-lg:overflow-visible">
        <div role="table" aria-label={`${group.name}, instância por instância`} data-mode={mode} data-crowded={crowded} data-solo={solo || (narrow && shown.length === 1)} data-lot={lotOnStreet && !noInstance} className={styles.street}
          style={{ '--shops': Math.max(1, shown.length) } as React.CSSProperties}>
          <div role="row" className={cn(styles.row, styles.top)}>
            <div role="columnheader" className="min-w-0">
              <ApiMark name={group.name} />
              <h2 className={cn('mt-4 text-[var(--title)] [overflow-wrap:anywhere]', crowded ? 'text-[28px] leading-9' : 'text-[40px] leading-12')}>{group.name}</h2>
              <p className="mt-1 text-[13px] leading-5">{plural(rows.length, 'endpoint', 'endpoints')}{instances.length > 1 ? ` em ${instances.length} instâncias` : ''}.{group.sourceFormat && SOURCE_LABEL[group.sourceFormat] ? ` ${SOURCE_LABEL[group.sourceFormat]}.` : ''}</p>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {hasUsage && <Segment label="O que comparar" value={mode} onChange={setChosenMode} options={[{ value: 'usage', label: 'Uso' }, { value: 'state', label: 'Ativação' }]} />}
                {!lotOnStreet && <Button variant="outline" asChild className="max-lg:h-10"><Link href={lot.href}><Plus aria-hidden="true" /> {lot.label}</Link></Button>}
              </div>
              {solo && current && <InstancePicker instances={instances} current={current} onChange={setCurrentId} />}
            </div>
            {shown.map((instance) => <StreetFacade key={instance.id} instance={instance} usage={usage} crowded={crowded} onOpen={() => setOpened({ kind: 'instance', id: instance.id })} />)}
            {lotOnStreet && <StreetLot {...lot} />}
          </div>

          {(rows.length > SMALL_API || filter !== 'all' || (drafts.length > 0 && drafts.length < rows.length)) && <StreetFilters rows={rows} filter={filter} onFilter={setFilter} category={category} onCategory={setCategory} />}

          {mode === 'state' && found.length > 0 && !noInstance && (
            <BandRow context={context} rows={picked.length ? picked : found} removable={picked.length > 0}
              leading={<Checkbox aria-label={picked.length === found.length ? 'Limpar escolha' : 'Escolher todos os endpoints'} checked={picked.length === found.length ? true : picked.length ? 'indeterminate' : false} onCheckedChange={() => choose(found.map((row) => row.key), picked.length !== found.length)} />}
              label={<span aria-live="polite">{picked.length ? `${picked.length} de ${found.length} escolhidos` : found.length === rows.length ? 'Todos os endpoints' : plural(found.length, 'encontrado', 'encontrados')}</span>} />
          )}
          <AnimatePresence initial={false}>
            {visible.flatMap((row, index) => [
              grouped && row.category !== visible[index - 1]?.category
                ? <BandRow key={`categoria-${row.category}`} context={context} rows={byCategory.get(row.category)!} label={row.category} /> : null,
              <EndpointRow key={row.key} row={row} context={context} selected={chosen.has(row.key)} onSelect={mode === 'state' && !noInstance ? (on) => choose([row.key], on) : undefined} />,
            ])}
          </AnimatePresence>
        </div>
        {hasMore && <LoadMore ref={endRef} onClick={showMore} className="px-2" />}
        <p className="px-2 py-4 text-[13px] text-[var(--muted)]" aria-live="polite">{
          !found.length && rows.length ? <>Nenhum endpoint com esse filtro. <Button variant="link" onClick={() => { setQuery(''); setFilter('all'); setCategory(''); }}>Limpar filtros</Button></>
          : noInstance ? 'Os endpoints passam a existir quando você cria uma instância.'
          : !rows.length ? 'Nenhum endpoint ainda. Crie o primeiro para os agentes usarem.'
          : mode === 'usage' ? `Chamadas dos agentes nos últimos 7 dias. Clique em uma linha para ver as opções do endpoint${instances.length > 1 ? ', ou em uma barra para abrir naquela instância' : ''}.`
          : `Só os endpoints ativos aparecem para os agentes.${hasUsage ? '' : ' As barras de uso surgem aqui depois da primeira chamada.'}`
        }</p>
      </div>

      <InstanceSheet group={group} instance={opened?.kind === 'instance' ? openedInstance ?? null : null} calls={openedInstance ? instanceCalls(openedInstance, usage) : 0}
        onEdit={(service) => { setOpened(null); setEditing(service); }} onClose={() => setOpened(null)} onRemoved={() => void afterRemoval()} />
      <EndpointSheet endpoint={openedEndpoint} where={placeName(openedInstance?.label)} usage={openedEndpoint ? usage.get(openedEndpoint.slug) : undefined} actions={actions}
        places={openedPlaces} placeId={openedInstance?.id} onPlace={(id) => setOpened({ kind: 'endpoint', id: openedRow!.cells.get(id)!.id, instanceId: id })} onClose={() => setOpened(null)} />
      <RestServiceDialog open={Boolean(editing)} onOpenChange={(open) => !open && setEditing(null)} initial={editing} onSaved={() => void reload()} />
    </MotionConfig>
  );
}
