'use client';

import { useState } from 'react';
import { ArrowRight, Eye, PenLine, TriangleAlert, Wand2 } from 'lucide-react';
import { ErrorState } from '@/components/empty-state';
import { ApiMark } from '@/components/rest-apis/awning';
import { fold, isReadOperation, plural } from '@/components/rest-apis/model';
import { Button } from '@/components/ui/button';
import { LoadMore } from '@/components/ui/load-more';
import { SearchField } from '@/components/ui/search-field';
import { Segment } from '@/components/ui/segment';
import { Switch } from '@/components/ui/switch';
import type { ImportedOperationPreview } from '@/lib/types';
import { useInfinite } from '@/lib/use-infinite';
import { IdentityFields } from './identity-fields';
import { OperationRow } from './operation-row';
import { SpecPicker } from './spec-picker';
import { StepFrame } from './step-frame';
import type { ImportPreview, PreviewSource } from './use-import-preview';

/** Até aqui a lista inteira cabe na vista, sem busca nem filtro. */
const SHORT_LIST = 12;
const PAGE = 60;

type Group = 'read' | 'write' | 'off';
const GROUPS: { id: Group; label: string; icon: typeof Eye }[] = [
  { id: 'read', label: 'Ler e consultar', icon: Eye },
  { id: 'write', label: 'Criar e alterar', icon: PenLine },
  { id: 'off', label: 'Não dá para importar', icon: TriangleAlert },
];
const groupOf = (operation: ImportedOperationPreview): Group => (!operation.compatible ? 'off' : isReadOperation(operation) ? 'read' : 'write');

/** Etapa 2: o que entra da API, com consultas e alterações separadas. */
export function ItemsStep({ draft, saving, error, onRead, onSave }: {
  draft: ImportPreview;
  saving: boolean;
  error: string;
  onRead: (source: PreviewSource, label: string, keepSpecs: boolean) => void;
  onSave: () => void;
}) {
  const { preview, identity, selected, picked, conflictCount } = draft;
  const [query, setQuery] = useState('');
  const [method, setMethod] = useState('all');
  const operations = preview?.operations ?? [];

  const groups = new Map<Group, ImportedOperationPreview[]>(GROUPS.map(({ id }) => [id, []]));
  const methods = new Map<string, number>();
  const term = fold(query);
  for (const operation of operations) {
    methods.set(operation.method, (methods.get(operation.method) ?? 0) + 1);
    const matches = (method === 'all' || operation.method === method)
      && (!term || fold([operation.name, draft.slugOf(operation), operation.path, operation.description, ...operation.tags].join(' ')).includes(term));
    if (matches) groups.get(groupOf(operation))!.push(operation);
  }
  const listed = GROUPS.flatMap(({ id }) => groups.get(id)!);
  const { visible, hasMore, showMore, endRef } = useInfinite(listed, { size: PAGE, resetKey: `${term}|${method}|${preview?.specUrl}` });
  if (!preview) return null;

  const ready = picked.length > 0 && !conflictCount && Boolean(identity.name.trim() && identity.slug.trim());
  const reads = operations.filter((operation) => groupOf(operation) === 'read').length;

  return (
    <StepFrame title={`O que entra de ${identity.name || 'esta API'}?`} mark={<ApiMark name={identity.name || 'A'} className="max-sm:hidden" />}
      lead={`Achamos ${plural(preview.summary.total, 'endpoint', 'endpoints')}. ${reads ? 'As consultas já vêm ligadas; o que altera dados você liga se precisar.' : 'Ligue só o que os agentes precisam.'}`}
      footer={(
        <>
          <Button size="lg" loading={saving} disabled={!ready} onClick={onSave}>{picked.length ? `Continuar com ${plural(picked.length, 'endpoint', 'endpoints')}` : 'Ligue pelo menos um'} <ArrowRight aria-hidden="true" /></Button>
          {conflictCount > 0 && <Button size="lg" variant="outline" onClick={draft.resolveConflicts}><Wand2 aria-hidden="true" /> Corrigir {plural(conflictCount, 'identificador repetido', 'identificadores repetidos')}</Button>}
          {error && <ErrorState message={error} className="min-w-0 flex-1" />}
        </>
      )}>
      <div className="grid items-start gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,1040px)_minmax(256px,320px)]">
        <div className="lg:sticky lg:top-0 lg:order-1"><IdentityFields identity={identity} servers={preview.servers} onChange={draft.rename} /></div>
        <div className="min-w-0">
          {draft.specs.length > 1 && (
            <SpecPicker specs={draft.specs} current={preview.specUrl} reading={Boolean(draft.reading)} sections={preview.detectedFormat === 'docs'}
              onPick={(spec) => onRead({ mode: 'url', url: spec.url, headers: draft.discoveryHeaders }, spec.label, true)} />
          )}
          {preview.warnings.length > 0 && (
            <div className="mb-4 flex gap-2 rounded-[var(--radius-card)] bg-[var(--warning-soft)] p-4 text-[13px] text-[var(--warning)]">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <ul className="grid min-w-0 gap-1 [overflow-wrap:anywhere]" aria-label="Avisos da leitura">{preview.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
            </div>
          )}
          {operations.length > SHORT_LIST && (
            <div className="mb-4 flex flex-wrap items-center gap-2">
              <SearchField label="Buscar endpoint" value={query} onChange={setQuery} className="w-full sm:w-72" />
              {methods.size > 1 && <Segment label="Método" value={method} onChange={setMethod} options={[{ value: 'all', label: 'Todos', count: operations.length }, ...[...methods].map(([value, count]) => ({ value, label: value, count }))]} />}
            </div>
          )}
          <ul className="[&>li:not(:first-child)>.group-head]:mt-4">
            {visible.map((operation, index) => {
              const id = groupOf(operation);
              const first = index === 0 || groupOf(visible[index - 1]) !== id;
              return (
                <li key={operation.key}>
                  {first && <GroupHead group={GROUPS.find((group) => group.id === id)!} operations={groups.get(id)!} selected={selected} disabled={saving} onToggle={draft.toggle} />}
                  <OperationRow operation={operation} slug={draft.slugOf(operation)} on={selected.has(operation.key)} conflict={draft.inConflict(operation)} disabled={saving}
                    onToggle={(on) => draft.toggle([operation], on)} onSlug={(slug) => draft.setSlug(operation.key, slug)} />
                </li>
              );
            })}
          </ul>
          {hasMore && <LoadMore ref={endRef} onClick={showMore} />}
          {!listed.length && <p className="py-6 text-[13px] text-[var(--muted)]">Nenhum endpoint com esse filtro. <Button variant="link" onClick={() => { setQuery(''); setMethod('all'); }}>Limpar filtros</Button></p>}
        </div>
      </div>
    </StepFrame>
  );
}

function GroupHead({ group, operations, selected, disabled, onToggle }: {
  group: (typeof GROUPS)[number];
  operations: ImportedOperationPreview[];
  selected: ReadonlySet<string>;
  disabled: boolean;
  onToggle: (operations: ImportedOperationPreview[], on: boolean) => void;
}) {
  const on = operations.filter((operation) => selected.has(operation.key)).length;
  const Icon = group.icon;
  return (
    <div className="group-head flex min-h-12 items-center gap-2 rounded-[var(--radius-control)] bg-[var(--tile)] px-3">
      <Icon className="size-4 shrink-0 text-[var(--title)]" aria-hidden="true" />
      <h3 className="min-w-0 flex-1 text-[14px] font-semibold text-[var(--title)]">{group.label} <span className="tabular ml-1 font-normal text-[var(--muted)]">{group.id === 'off' ? operations.length : `${on} de ${operations.length}`}</span></h3>
      {group.id !== 'off' && <Switch aria-label={`Ligar tudo em ${group.label}`} disabled={disabled} checked={on === operations.length ? true : on ? 'mixed' : false} onCheckedChange={(value) => onToggle(operations, value)} />}
    </div>
  );
}
