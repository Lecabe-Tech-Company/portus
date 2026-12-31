'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { CircleAlert, Save } from 'lucide-react';
import { toast } from 'react-toastify';
import { ErrorState } from '@/components/empty-state';
import { draftFrom, METHODS, payloadFrom, schemaProblem, urlChange, type EndpointDraft } from '@/components/rest-endpoint/draft';
import { FlowTab } from '@/components/rest-endpoint/flow-tab';
import { GeneralTab } from '@/components/rest-endpoint/general-tab';
import { HeadersTab } from '@/components/rest-endpoint/headers-tab';
import { ParamsTab } from '@/components/rest-endpoint/params-tab';
import { SchemaEditor } from '@/components/rest-endpoint/schema-editor';
import { RestServiceAuthDialog } from '@/components/rest-service-auth-dialog';
import { RestServiceDialog } from '@/components/rest-service-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { slugify, useApi } from '@/lib/hooks';
import type { HttpMethod, RestEndpointDetail, RestEndpointSummary, RestServiceSummary, StoredValueMetadata } from '@/lib/types';

const TABS = ['geral', 'valores', 'cabecalhos', 'fluxo', 'formatos'] as const;
export type EndpointFormTab = (typeof TABS)[number];

/** Aba onde cada campo mora, para o erro do servidor abrir o lugar certo. */
const FIELD_TAB: Record<string, EndpointFormTab> = { urlParams: 'valores', headers: 'cabecalhos', hooks: 'fluxo', inputSchema: 'formatos', outputSchema: 'formatos' };
const tabOf = (field: string) => FIELD_TAB[field.split('.')[0]] ?? 'geral';

/** Criar e editar endpoint: endereço sempre à vista em cima e o resto em abas, na mesma ordem da tela de teste. */
export function RestEndpointForm({ initial, defaultServiceId, defaultTab, onSaved }: {
  initial?: RestEndpointDetail;
  defaultServiceId?: string | null;
  defaultTab?: string | null;
  onSaved: (endpoint: RestEndpointDetail) => void;
}) {
  const services = useApi<RestServiceSummary[]>('/rest-services');
  const stored = useApi<StoredValueMetadata[]>('/stored-values');
  const endpoints = useApi<RestEndpointSummary[]>('/rest-endpoints');
  const [draft, setDraft] = useState<EndpointDraft>(() => draftFrom(initial, defaultServiceId));
  const [slugTouched, setSlugTouched] = useState(Boolean(initial));
  const [tab, setTab] = useState<EndpointFormTab>(TABS.find((id) => id === defaultTab) ?? 'geral');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [dialog, setDialog] = useState<'service' | 'auth' | null>(null);

  const patch = (change: Partial<EndpointDraft>) => setDraft((current) => ({ ...current, ...change }));
  const service = services.data?.find((item) => item.id === draft.serviceId) ?? null;
  const isTokenSource = Boolean(initial && service?.auth?.type === 'custom_token' && service.auth.config?.authEndpointId === initial.id);
  const candidates = useMemo(() => (endpoints.data ?? []).filter((endpoint) => endpoint.id !== initial?.id), [endpoints.data, initial?.id]);
  const urlHelp = initial && draft.url !== initial.url && draft.responsePolicy === 'metadata_only'
    ? 'Endereço novo: a sanitização está ligada. Se você confia nele, desligue em Geral.'
    : 'Use {nome} onde o agente informa um dado. Endereços da rede interna são bloqueados.';
  const failedTabs = new Set(Object.keys(errors).filter((field) => field !== 'url' && field !== 'method').map(tabOf));

  function fail(fields: Record<string, string>, message: string) {
    setErrors(fields);
    setError(message);
    const first = Object.keys(fields).find((field) => field !== 'url' && field !== 'method');
    if (first) setTab(tabOf(first));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const problems = Object.fromEntries((['inputSchema', 'outputSchema'] as const).flatMap((field) => { const problem = schemaProblem(draft[field]); return problem ? [[field, problem]] : []; }));
    if (Object.keys(problems).length) return fail(problems, 'Corrija o formato antes de salvar.');
    let payload: ReturnType<typeof payloadFrom>;
    try {
      payload = payloadFrom(draft);
    } catch (cause) {
      return fail({ hooks: '' }, (cause as Error).message);
    }
    fail({}, '');
    setSaving(true);
    try {
      const saved = initial ? await api.patch<RestEndpointDetail>(`/rest-endpoints/${initial.id}`, payload) : await api.post<RestEndpointDetail>('/rest-endpoints', payload);
      toast.success(initial ? 'Endpoint salvo.' : 'Endpoint criado.');
      onSaved(saved);
    } catch (cause) {
      fail(fieldErrors(cause), errorMessage(cause));
      setSaving(false);
    }
  }

  const triggers: { id: EndpointFormTab; label: string; count?: number }[] = [
    { id: 'geral', label: 'Geral' },
    { id: 'valores', label: 'Valores', count: draft.urlParams.length + draft.fixedQuery.length },
    { id: 'cabecalhos', label: 'Cabeçalhos', count: draft.headers.length },
    { id: 'fluxo', label: 'Antes e depois', count: draft.preHooks.length + draft.postHooks.length },
    { id: 'formatos', label: 'Formatos', count: Number(Boolean(draft.inputSchema.trim())) + Number(Boolean(draft.outputSchema.trim())) },
  ];

  return (
    <>
      <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
        <div className="grid shrink-0 grid-cols-[112px_minmax(0,1fr)] gap-2 rounded-[var(--radius-card)] bg-[var(--tile)] p-2 sm:grid-cols-[128px_minmax(0,1fr)_auto]">
          <SearchSelect aria-label="Método" className="w-full" value={draft.method} onValueChange={(method) => patch({ method: method as HttpMethod })}>
            {METHODS.map((method) => <option key={method} value={method}>{method}</option>)}
          </SearchSelect>
          <Input type="url" aria-label="Endereço do endpoint" aria-invalid={errors.url ? true : undefined} aria-describedby="ep-url-help" className="h-10 font-mono" placeholder="https://api.empresa.com/v1/pedidos/{id}" autoComplete="off" spellCheck={false}
            value={draft.url} onChange={(event) => patch(urlChange(draft, event.target.value, initial?.url))} />
          <Button type="submit" size="lg" loading={saving} className="max-sm:col-span-2"><Save aria-hidden="true" /> {initial ? 'Salvar' : 'Criar endpoint'}</Button>
        </div>
        <p id="ep-url-help" className={`mt-2 shrink-0 text-[13px] leading-5 ${errors.url ? 'text-[var(--danger)]' : 'text-[var(--muted)] max-lg:sr-only'}`}>{errors.url || errors.method || urlHelp}</p>
        {error && <ErrorState message={error} className="mt-2 shrink-0" />}

        <Tabs value={tab} onValueChange={(value) => setTab(value as EndpointFormTab)} className="mt-3 flex min-h-0 flex-1 flex-col">
          <TabsList aria-label="Partes do endpoint" className="shrink-0">
            {triggers.map(({ id, label, count }) => (
              <TabsTrigger key={id} value={id}>{label}{count ? <span className="tabular text-[12px]">{count}</span> : null}{failedTabs.has(id) && <CircleAlert className="size-4 text-[var(--danger)]" aria-label="tem erro" />}</TabsTrigger>
            ))}
          </TabsList>
          <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-4 pt-6 [scrollbar-width:thin]">
            <TabsContent value="geral">
              <GeneralTab draft={draft} patch={patch} errors={errors} services={services.data ?? []} onNewApi={() => setDialog('service')}
                onName={(name) => patch({ name, ...(slugTouched ? {} : { slug: slugify(name) }) })} onSlug={(slug) => { setSlugTouched(true); patch({ slug }); }} />
            </TabsContent>
            <TabsContent value="valores"><ParamsTab draft={draft} patch={patch} error={errors.urlParams} stored={stored.data ?? []} /></TabsContent>
            <TabsContent value="cabecalhos"><HeadersTab draft={draft} patch={patch} error={errors.headers} stored={stored.data ?? []} storedError={Boolean(stored.error)} /></TabsContent>
            <TabsContent value="fluxo"><FlowTab draft={draft} patch={patch} service={service} isTokenSource={isTokenSource} candidates={candidates} onOpenAuth={() => setDialog('auth')} /></TabsContent>
            <TabsContent value="formatos">
              <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-2">
                <SchemaEditor id="ep-input-schema" title="O que a API recebe" value={draft.inputSchema} onChange={(inputSchema) => patch({ inputSchema })} error={errors.inputSchema}
                  description={draft.method === 'GET' ? 'GET não envia corpo. Deixe vazio e use os valores da URL.' : 'O corpo é conferido com este formato antes de sair.'} />
                <SchemaEditor id="ep-output-schema" title="O que a API devolve" value={draft.outputSchema} onChange={(outputSchema) => patch({ outputSchema })} error={errors.outputSchema}
                  description={'Com "additionalProperties": false, só os campos declarados chegam ao agente.'} />
              </div>
            </TabsContent>
          </div>
        </Tabs>
      </form>

      <RestServiceDialog open={dialog === 'service'} onOpenChange={(open) => !open && setDialog(null)} onSaved={(created) => { patch({ serviceId: created.id }); void services.reload(); }} />
      {service && <RestServiceAuthDialog open={dialog === 'auth'} service={service} endpoints={(endpoints.data ?? []).filter((endpoint) => endpoint.serviceId === service.id)} onOpenChange={(open) => !open && setDialog(null)} onSaved={() => void services.reload()} />}
    </>
  );
}
