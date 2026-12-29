'use client';

import { useEffect, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { headerFieldsFrom } from '@/components/rest-apis/header-fields';
import { plural } from '@/components/rest-apis/model';
import { Skeleton } from '@/components/ui/skeleton';
import { api, errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import type { OfficialRestApi, RestApiDefinitionSummary, RestServiceSummary } from '@/lib/types';
import { AccessStep } from './access-step';
import type { ImportedApi } from './instance-form';
import { InstancesStep, type CreatedInstance } from './instances-step';
import { ItemsStep } from './items-step';
import { SourceStep, type SourceMode } from './source-step';
import { StepFrame, Steps, type Stage } from './step-frame';
import { useImportPreview } from './use-import-preview';

const withoutLogin = (headers: ImportedApi['headers'], needsLogin: boolean) => (needsLogin ? headers.filter((header) => header.name.toLowerCase() !== 'authorization') : headers);

/** Traz uma API de ponta a ponta. `preset` abre um modelo pronto; `definitionId` pula para uma nova instância. */
export function ImportFlow({ preset, definitionId }: { preset: string | null; definitionId: string | null }) {
  const models = useApi<OfficialRestApi[]>('/rest-endpoints/import/official');
  const definitions = useApi<RestApiDefinitionSummary[]>('/rest-api-definitions');
  const draft = useImportPreview(definitions.data?.map((definition) => definition.slug));
  const [mode, setMode] = useState<SourceMode>('model');
  const [stage, setStage] = useState<Stage>('source');
  const [source, setSource] = useState<ImportedApi | null>(null);
  const [existing, setExisting] = useState(0);
  const [created, setCreated] = useState<CreatedInstance[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [openError, setOpenError] = useState('');
  const started = useRef(false);

  const importedOf = (model: OfficialRestApi) => definitions.data?.find((item) => item.slug === model.slug && item.sourceFormat === 'official-rest' && item.docsUrl === model.docsUrl);
  const modelOf = (definition: RestApiDefinitionSummary) => (definition.sourceFormat === 'official-rest' ? models.data?.find((model) => model.docsUrl === definition.docsUrl) : undefined);

  async function read(...args: Parameters<typeof draft.read>) {
    if (await draft.read(...args)) setStage('items');
  }

  /** API já importada: os nomes dos cabeçalhos vêm de uma instância irmã, porque o modelo salvo não os devolve. */
  async function openDefinition(definition: RestApiDefinitionSummary) {
    const needsLogin = modelOf(definition)?.authentication === 'oauth2';
    setOpenError('');
    try {
      const services = await api.get<RestServiceSummary[]>('/rest-services');
      const sibling = services.find((service) => service.definitionId === definition.id);
      const detail = sibling && await api.get<RestServiceSummary>(`/rest-services/${sibling.id}`);
      const official = !sibling && modelOf(definition);
      setSource({
        id: definition.id, name: definition.name, slug: definition.slug, baseUrl: definition.baseUrl ?? '', needsLogin,
        help: definition.sourceFormat === 'official-rest' ? definition.description : '',
        headers: withoutLogin(headerFieldsFrom(detail ? detail.headerFields : official ? await suggestedHeaders(official.slug) : []), needsLogin),
      });
      setExisting(definition.instanceCount);
      setStage('instances');
    } catch (cause) {
      setOpenError(errorMessage(cause));
    }
  }

  function pick(model: OfficialRestApi) {
    const definition = importedOf(model);
    if (definition) void openDefinition(definition);
    else void read({ mode: 'official', slug: model.slug }, model.name);
  }

  // Link vindo do catálogo ou da página da API: começa sozinho, uma vez.
  useEffect(() => {
    if (started.current || (!preset && !definitionId) || !models.data || !definitions.data) return;
    started.current = true;
    const model = preset && models.data.find((item) => item.slug === preset);
    const definition = definitionId && definitions.data.find((item) => item.id === definitionId);
    if (definition) void openDefinition(definition);
    else if (model) pick(model);
    else setOpenError(preset ? 'Este modelo não está mais no catálogo. Escolha outro.' : 'Esta API não foi encontrada. Escolha outra.');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [models.data, definitions.data]);

  async function save() {
    setSaving(true);
    setSaveError('');
    try {
      const saved = await draft.save();
      if (!saved || !draft.preview) return;
      const { authSchemes, serviceSuggestion } = draft.preview;
      const official = serviceSuggestion.sourceFormat === 'official-rest' ? models.data?.find((model) => model.docsUrl === serviceSuggestion.docsUrl) : undefined;
      const needsLogin = official ? official.authentication === 'oauth2' : authSchemes.some((scheme) => scheme.scheme === 'oauth2');
      const suggested = authSchemes.flatMap((scheme) => (scheme.headerName ? [{ name: scheme.headerName, prefix: scheme.prefix }] : []));
      setSource({ id: saved.id, name: saved.name, slug: saved.slug, baseUrl: draft.identity.baseUrl, help: official ? serviceSuggestion.description : '', needsLogin, headers: withoutLogin(headerFieldsFrom(suggested), needsLogin) });
      setExisting(0);
      setStage('instances');
    } catch (cause) {
      setSaveError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  const reimportable = source && models.data?.find((model) => importedOf(model)?.id === source.id);
  const listError = models.error ?? definitions.error;
  const waiting = !draft.reading && stage === 'source' && (preset || definitionId) && !listError && !openError && !draft.error && !draft.preview;
  const texts: Record<Stage, string> = {
    source: source?.name || draft.identity.name || 'Modelo, link ou arquivo',
    items: stage === 'instances' || stage === 'access' ? (existing ? 'Já importados' : plural(draft.picked.length, 'endpoint', 'endpoints')) : 'O que os agentes podem usar',
    instances: created.length ? plural(created.length, 'instância', 'instâncias') : 'Endereço e credenciais',
    access: 'O que já fica ligado',
  };

  return (
    <MotionConfig reducedMotion="user">
      <PageHeader title="Importar API" description="Use um modelo pronto, o link da documentação ou um arquivo." back={{ label: 'APIs', href: '/endpoints' }} />
      <Steps stage={stage} texts={texts} canReturn={stage === 'items' && !saving} onReturn={() => { draft.reset(); setStage('source'); }} />
      {listError && mode !== 'model' && stage === 'source' && <ErrorState message={listError} className="mb-4" onRetry={() => { void models.reload(); void definitions.reload(); }} />}
      {openError && <ErrorState message={openError} className="mb-4" />}
      {draft.reading || waiting ? <Reading name={draft.reading ?? 'a API'} />
        : stage === 'source' ? <SourceStep mode={mode} onMode={setMode} models={models} importedOf={importedOf} draft={draft} onPick={pick} onRead={read} />
        : stage === 'items' ? <ItemsStep key={draft.preview?.specUrl} draft={draft} saving={saving} error={saveError || draft.error} onRead={read} onSave={save} />
        : stage === 'instances' && source ? (
          <InstancesStep source={source} existing={existing} created={created} onCreated={(instance) => setCreated((list) => [...list, instance])} onContinue={() => setStage('access')}
            onReimport={reimportable && !draft.preview ? () => void read({ mode: 'official', slug: reimportable.slug }, reimportable.name) : undefined} />
        ) : source && <AccessStep api={source} created={created} />}
    </MotionConfig>
  );
}

/** Um modelo pronto sem nenhuma instância ainda: relê o modelo só para saber quais cabeçalhos ele pede. */
async function suggestedHeaders(slug: string) {
  const { authSchemes } = await api.post<{ authSchemes: { headerName?: string; prefix?: string }[] }>('/rest-endpoints/import/preview', { mode: 'official', slug });
  return authSchemes.flatMap(({ headerName, prefix }) => (headerName ? [{ name: headerName, prefix }] : []));
}

function Reading({ name }: { name: string }) {
  return (
    <StepFrame title={`Lendo ${name}`} lead="Separando o que consulta do que altera dados.">
      <div role="status" aria-label={`Lendo ${name}`} className="grid max-w-[1040px] gap-2">{Array.from({ length: 6 }, (_, index) => <Skeleton key={index} className="h-12" />)}</div>
    </StepFrame>
  );
}
