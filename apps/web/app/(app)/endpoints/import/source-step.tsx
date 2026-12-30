'use client';

import { useState } from 'react';
import { ModelTile } from '@/components/rest-apis/model-tile';
import { fold, plural } from '@/components/rest-apis/model';
import { ErrorState } from '@/components/empty-state';
import { SearchField } from '@/components/ui/search-field';
import { Segment } from '@/components/ui/segment';
import { Skeleton } from '@/components/ui/skeleton';
import type { OfficialRestApi, RestApiDefinitionSummary } from '@/lib/types';
import { FileSource, LinkSource } from './source-forms';
import { StepFrame } from './step-frame';
import type { ImportPreview, PreviewSource } from './use-import-preview';

export type SourceMode = 'model' | 'link' | 'file';

interface Models {
  data?: OfficialRestApi[];
  error: string | null;
  loading: boolean;
  reload: () => void;
}

function ModelPicker({ models, importedOf, disabled, onPick }: { models: Models; importedOf: (model: OfficialRestApi) => RestApiDefinitionSummary | undefined; disabled: boolean; onPick: (model: OfficialRestApi) => void }) {
  const [query, setQuery] = useState('');
  const term = fold(query);
  const shown = (models.data ?? []).filter((model) => fold(`${model.name} ${model.category} ${model.summary}`).includes(term));
  return (
    <>
      <SearchField label="Buscar sistema" value={query} onChange={setQuery} shortcut className="[&_input]:h-10" />
      {models.error && <ErrorState className="mt-4" message={models.error} onRetry={models.reload} />}
      <div className="mt-4 grid grid-cols-2 gap-2 sm:gap-4 md:grid-cols-3 xl:grid-cols-5 min-[1900px]:grid-cols-7">
        {models.loading && Array.from({ length: 10 }, (_, index) => <Skeleton key={index} className="h-36 rounded-[var(--radius-tile)]" />)}
        {shown.map((model) => {
          const imported = importedOf(model);
          return <ModelTile key={model.slug} model={model} disabled={disabled} onPick={() => onPick(model)} note={imported && (imported.instanceCount ? `Já importada, ${plural(imported.instanceCount, 'instância', 'instâncias')}` : 'Já importada, sem instância')} />;
        })}
      </div>
      {models.data && !shown.length && <p className="py-6 text-[13px] text-[var(--muted)]">Não temos esse modelo ainda. Use o link da documentação.</p>}
    </>
  );
}

/** Etapa 1: modelo pronto, link da documentação ou arquivo. */
export function SourceStep({ mode, onMode, models, importedOf, draft, onPick, onRead }: {
  mode: SourceMode;
  onMode: (mode: SourceMode) => void;
  models: Models;
  importedOf: (model: OfficialRestApi) => RestApiDefinitionSummary | undefined;
  draft: ImportPreview;
  onPick: (model: OfficialRestApi) => void;
  onRead: (source: PreviewSource, label: string) => void;
}) {
  const change = (next: SourceMode) => { draft.setError(''); onMode(next); };
  return (
    <StepFrame title="De onde vem a API?" lead="Você importa uma vez. Depois cria uma instância para cada conta ou loja, com endereço e credenciais próprios.">
      <Segment label="De onde vem" value={mode} onChange={change} options={[{ value: 'model', label: 'Modelo pronto' }, { value: 'link', label: 'Link da documentação' }, { value: 'file', label: 'Arquivo' }]} />
      <div className="mt-4">
        {draft.error && <ErrorState className="mb-4 max-w-[880px]" message={draft.error} />}
        {mode === 'model' && <ModelPicker models={models} importedOf={importedOf} disabled={Boolean(draft.reading)} onPick={onPick} />}
        {mode === 'link' && <LinkSource onRead={onRead} />}
        {mode === 'file' && <FileSource onRead={onRead} />}
      </div>
    </StepFrame>
  );
}
