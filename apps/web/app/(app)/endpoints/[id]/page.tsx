'use client';

import Link from 'next/link';
import { use, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Pencil, Play, Trash2 } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { toast } from 'react-toastify';
import { CopyButton } from '@/components/copy-button';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { ResponsePolicySwitch } from '@/components/rest-endpoint/response-policy-switch';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { Segment } from '@/components/ui/segment';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { api, errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import type { RestEndpointDetail, RestEndpointTestResult } from '@/lib/types';
import { cn } from '@/lib/utils';
import { editableParams, requestValues, sampleBody } from './endpoint-request';
import { RequestPanel } from './request-panel';
import { ResponsePanel } from './response-panel';

/** URL com os marcadores {x} destacados. */
function UrlWithParams({ url }: { url: string }) {
  return url.split(/(\{[^}]+\})/g).map((part, index) => (part.startsWith('{')
    ? <mark key={index} className="rounded bg-[var(--selected)] px-0.5 text-[var(--on-selected)]">{part}</mark>
    : <span key={index}>{part}</span>));
}

function EndpointSkeleton() {
  return (
    <div role="status" aria-label="Carregando" className="flex min-h-0 flex-1 flex-col gap-4">
      <Skeleton className="h-14 rounded-[var(--radius-card)]" />
      <Skeleton className="h-6 w-64" />
      <div className="grid flex-1 gap-8 lg:grid-cols-2"><div className="grid content-start gap-3">{Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-10" />)}</div><Skeleton className="min-h-64 rounded-[var(--radius-tile)]" /></div>
    </div>
  );
}

function EndpointWorkbench({ endpoint, reload }: { endpoint: RestEndpointDetail; reload: () => Promise<void> }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const params = useMemo(() => editableParams(endpoint), [endpoint]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [typedBody, setTypedBody] = useState<string | null>(null);
  const [view, setView] = useState<'request' | 'response'>('request');
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RestEndpointTestResult | null>(null);
  const [saving, setSaving] = useState(false);
  const body = typedBody ?? (endpoint.method === 'GET' ? '' : sampleBody(endpoint.inputSchema));

  async function run(event: FormEvent) {
    event.preventDefault();
    setView('response');
    setError(null);
    setResult(null);
    let parsedBody: unknown;
    if (endpoint.method !== 'GET' && body.trim()) {
      try {
        parsedBody = JSON.parse(body);
      } catch {
        setError('O corpo não é um JSON válido. Confira vírgulas e aspas.');
        return;
      }
    }
    setTesting(true);
    try {
      setResult(await api.post<RestEndpointTestResult>(`/rest-endpoints/${endpoint.id}/test`, { ...requestValues(params, values), ...(parsedBody !== undefined ? { body: parsedBody } : {}) }));
    } catch (cause) {
      setError(errorMessage(cause));
    }
    setTesting(false);
  }

  async function save(change: Partial<Pick<RestEndpointDetail, 'enabled' | 'responsePolicy'>>) {
    setSaving(true);
    try {
      await api.patch(`/rest-endpoints/${endpoint.id}`, change);
      await reload();
    } catch (cause) {
      toast.error(errorMessage(cause));
    }
    setSaving(false);
  }

  async function remove() {
    const confirmed = await confirmAction({
      title: `Excluir ${endpoint.name}?`,
      description: 'Os agentes deixam de chamar este endpoint na próxima tentativa. Não dá para desfazer.',
      confirmLabel: 'Excluir',
      destructive: true,
    });
    if (!confirmed) return;
    try {
      await api.del(`/rest-endpoints/${endpoint.id}`);
      toast.success('Endpoint excluído.');
      router.push(`/endpoints${endpoint.serviceId ? `?api=${endpoint.serviceId}` : ''}`);
    } catch (cause) {
      toast.error(errorMessage(cause));
    }
  }

  function onShortcut(event: KeyboardEvent) {
    if (!(event.ctrlKey || event.metaKey) || event.key !== 'Enter' || !endpoint.enabled) return;
    event.preventDefault();
    form.current?.requestSubmit();
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col max-lg:min-h-fit max-lg:flex-none" onKeyDown={onShortcut}>
      <PageHeader title={endpoint.name} description={endpoint.description || undefined}
        back={endpoint.service ? { label: endpoint.service.name, href: `/endpoints?api=${endpoint.service.id}` } : { label: 'Avulsos', href: '/endpoints?api=none' }}>
        <Button variant="outline" asChild><Link href={`/endpoints/${endpoint.id}/edit`}><Pencil aria-hidden="true" /> Editar</Link></Button>
        <Button variant="destructive-outline" onClick={remove}><Trash2 aria-hidden="true" /> Excluir</Button>
      </PageHeader>

      <form ref={form} onSubmit={run} className="flex shrink-0 flex-wrap items-center gap-3 rounded-[var(--radius-card)] bg-[var(--tile)] p-2 pl-4">
        <span className="shrink-0 font-mono text-[13px] font-semibold text-[var(--title)]">{endpoint.method}</span>
        <code className="min-w-0 flex-1 font-mono text-[13px] leading-5 text-[var(--title)] [overflow-wrap:anywhere]"><UrlWithParams url={endpoint.url} /></code>
        <CopyButton value={endpoint.url} label="Copiar endereço" className="h-10 w-10 justify-center p-0 [&>span]:sr-only" />
        <Button type="submit" size="lg" loading={testing} disabled={!endpoint.enabled} title="Ctrl+Enter" className="max-sm:w-full"><Play aria-hidden="true" /> Executar</Button>
      </form>
      <div className="mt-3 grid shrink-0 items-start gap-x-8 gap-y-3 lg:grid-cols-2">
        <label className="flex items-center gap-3 text-[13px]">
          <Switch checked={endpoint.enabled} disabled={saving} onCheckedChange={(enabled) => void save({ enabled })} aria-label="Endpoint ativo" />
          <span><strong className="text-[var(--title)]">{endpoint.enabled ? 'Ativo.' : 'Rascunho.'}</strong> {endpoint.enabled ? 'Os agentes com acesso podem chamar. Executar aqui faz uma chamada de verdade.' : 'Nenhum agente vê este endpoint. Ative para testar.'}</span>
        </label>
        <ResponsePolicySwitch id="endpoint-policy" policy={endpoint.responsePolicy} disabled={saving} onChange={(responsePolicy) => void save({ responsePolicy })} />
      </div>

      <Segment label="Parte do teste" value={view} onChange={setView} className="mt-4 self-start lg:hidden" options={[{ value: 'request', label: 'Chamada' }, { value: 'response', label: result ? `Resposta ${result.status}` : 'Resposta' }]} />
      <div className="mt-4 grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-2">
        <section aria-label="Chamada" className={cn('min-h-0 min-w-0 flex-col', view === 'request' ? 'flex' : 'hidden lg:flex')}>
          <RequestPanel endpoint={endpoint} params={params} values={values} onValue={(key, value) => setValues((current) => ({ ...current, [key]: value }))} body={body} onBody={setTypedBody} />
        </section>
        <ResponsePanel testing={testing} error={error} result={result} needsValues={params.some((param) => param.required)} policy={endpoint.responsePolicy} className={view === 'response' ? 'flex' : 'hidden lg:flex'} />
      </div>
    </div>
  );
}

/** Tela de trabalho de um endpoint: preencher, executar e comparar o que a API manda com o que o agente recebe. */
export default function EndpointPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const endpoint = useApi<RestEndpointDetail>(`/rest-endpoints/${id}`);
  if (endpoint.data) return <MotionConfig reducedMotion="user"><EndpointWorkbench key={id} endpoint={endpoint.data} reload={endpoint.reload} /></MotionConfig>;
  return (
    <>
      <PageHeader title="Endpoint" back={{ label: 'APIs', href: '/endpoints' }} />
      {endpoint.error ? <ErrorState message={endpoint.error} onRetry={endpoint.reload} /> : <EndpointSkeleton />}
    </>
  );
}
