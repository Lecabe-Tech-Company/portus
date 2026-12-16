'use client';

import Link from 'next/link';
import { use, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  KeyRound,
  Lock,
  Pencil,
  Play,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'react-toastify';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { HttpMethodBadge } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CodeCopyField } from '@/components/ui/code-copy-field';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Pending, SkeletonRows } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CopyButton } from '@/components/copy-button';
import { cn } from '@/lib/utils';
import { Textarea } from '@/components/ui/textarea';
import { api, errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import type { RestEndpointDetail, RestEndpointTestResult, UrlParamMapping } from '@/lib/types';

function sampleFromSchema(schema: Record<string, unknown> | null): string {
  if (!schema || typeof schema !== 'object') return '';
  const props = schema.properties as Record<string, Record<string, unknown>> | undefined;
  if (!props || typeof props !== 'object') return '{}';
  const obj: Record<string, unknown> = {};
  for (const [k, def] of Object.entries(props)) {
    const t = Array.isArray(def?.type) ? def.type[0] : def?.type;
    if (def?.default !== undefined) obj[k] = def.default;
    else if (Array.isArray(def?.enum) && def.enum.length) obj[k] = def.enum[0];
    else if (t === 'number' || t === 'integer') obj[k] = 0;
    else if (t === 'boolean') obj[k] = false;
    else if (t === 'array') obj[k] = [];
    else if (t === 'object') obj[k] = {};
    else obj[k] = '';
  }
  return JSON.stringify(obj, null, 2);
}

const AUTH_TYPE_LABEL: Record<string, string> = {
  bearer_token: 'Bearer Token (Header)',
  oauth2_client_credentials: 'OAuth 2.0 (Client Credentials)',
  oauth2_authorization_code: 'OAuth 2.0 (Authorization Code)',
  custom_token: 'Endpoint de Token Customizado',
};

export default function EndpointInspectAndTestPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const epApi = useApi<RestEndpointDetail>(`/rest-endpoints/${id}`);

  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [bodyText, setBodyText] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [result, setResult] = useState<RestEndpointTestResult | null>(null);
  const [view, setView] = useState<'request' | 'response'>('request');
  const formRef = useRef<HTMLFormElement>(null);

  const ep = epApi.data;
  const effectiveBody = useMemo(() => {
    if (bodyText !== null) return bodyText;
    if (!ep || ep.method === 'GET') return '';
    return sampleFromSchema(ep.inputSchema);
  }, [bodyText, ep]);

  async function runTest(e: React.FormEvent) {
    e.preventDefault();
    if (!ep) return;
    setTesting(true);
    setTestError(null);
    setResult(null);

    const pathParams: Record<string, unknown> = {};
    const query: Record<string, unknown> = {};

    setView('response');
    for (const p of paramsFor(ep)) {
      const key = p.sourceKey?.trim() || p.name;
      const raw = (paramValues[key] ?? p.defaultValue ?? '').trim();
      if (!raw) continue;
      const parseVal = (v: string) => {
        if (p.type === 'integer' || p.type === 'number') return Number(v);
        if (p.type === 'boolean') return v === 'true';
        return v;
      };
      if (p.in === 'path') {
        pathParams[key] = parseVal(raw);
      } else if (p.multiple) {
        query[key] = raw.split(',').map((s) => parseVal(s.trim())).filter((x) => x !== '');
      } else {
        query[key] = parseVal(raw);
      }
    }

    let parsedBody: unknown;
    if (ep.method !== 'GET' && effectiveBody.trim()) {
      try {
        parsedBody = JSON.parse(effectiveBody);
      } catch {
        setTestError('O corpo JSON do teste possui sintaxe inválida.');
        setTesting(false);
        return;
      }
    }

    try {
      const res = await api.post<RestEndpointTestResult>(`/rest-endpoints/${ep.id}/test`, {
        ...(Object.keys(pathParams).length ? { pathParams } : {}),
        ...(Object.keys(query).length ? { query } : {}),
        ...(parsedBody !== undefined ? { body: parsedBody } : {}),
      });
      setResult(res);
    } catch (err) {
      setTestError(errorMessage(err));
    }
    setTesting(false);
  }

  async function remove() {
    if (!ep) return;
    const ok = await confirmAction({
      title: `Excluir endpoint ${ep.name}?`,
      description: 'Esta ação remove o endpoint permanentemente e ele deixa de ser exposto aos agentes.',
      destructive: true,
      confirmLabel: 'Excluir',
    });
    if (!ok) return;
    try {
      await api.del(`/rest-endpoints/${ep.id}`);
      toast.success('Endpoint excluído.');
      router.push(ep.serviceId ? `/endpoints?api=${ep.serviceId}` : '/endpoints');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  if (epApi.error) return <ErrorState message={epApi.error} onRetry={epApi.reload} />;
  if (epApi.loading || !ep) return <SkeletonRows count={8} />;
  const hasServiceAuth = Boolean(ep.service?.authType && ep.service.authType !== 'none' && ep.useServiceAuth !== false);
  const preHooks = ep.hooks?.pre ?? [];
  const postHooks = ep.hooks?.post ?? [];
  const editableParams = paramsFor(ep);
  const pathCount = editableParams.filter((p) => p.in === 'path').length;
  const flowCount = preHooks.length + postHooks.length + (hasServiceAuth ? 1 : 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); formRef.current?.requestSubmit(); } }}>
      <PageHeader
        title={<span className="inline-flex flex-wrap items-center gap-2.5"><span className="min-w-0 [overflow-wrap:anywhere]">{ep.name}</span>{ep.enabled ? <Badge variant="positive">Ativo</Badge> : <Badge variant="neutral">Rascunho</Badge>}</span>}
        breadcrumbs={[
          { label: 'APIs', href: '/endpoints' },
          ep.service ? { label: ep.service.name, href: `/endpoints?api=${ep.service.id}` } : { label: 'Sem API vinculada', href: '/endpoints' },
          { label: ep.name },
        ]}
      >
        <Button variant="destructive-outline" onClick={remove}><Trash2 /> Excluir</Button>
        <Button variant="outline" asChild><Link href={`/endpoints/${ep.id}/edit`}><Pencil /> Editar</Link></Button>
      </PageHeader>

      {/* Barra de requisição, como no Postman. */}
      <form ref={formRef} onSubmit={runTest} className="mb-3 flex shrink-0 flex-wrap items-stretch gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 max-sm:basis-full">
          <HttpMethodBadge method={ep.method} />
          <code className="code-block min-w-0 flex-1 [overflow-wrap:anywhere] text-[13px] text-[var(--title)]" title={ep.url}><UrlWithParams url={ep.url} /></code>
          <CopyButton value={ep.url} label="Copiar URL" className="max-sm:[&>span]:sr-only" />
        </div>
        <Button type="submit" loading={testing} disabled={!ep.enabled} title="Ctrl+Enter" className="max-sm:w-full">
          <Play className="size-3.5" /> Executar
        </Button>
      </form>
      {!ep.enabled && <p className="mb-2 text-[12.5px] text-[var(--warning)]">Endpoint em rascunho: ative-o em <Link className="underline" href={`/endpoints/${ep.id}/edit`}>Editar</Link> para poder testar.</p>}

      {/* Celular: requisição e resposta em abas; desktop: lado a lado. */}
      <div className="mb-2 flex gap-1 lg:hidden" role="tablist" aria-label="Painéis">
        {(['request', 'response'] as const).map((v) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
            className={cn('flex-1 rounded-[var(--radius-control)] px-3 py-1.5 text-[13px] font-medium', view === v ? 'bg-[var(--surface-warm)] text-[var(--title)]' : 'text-[var(--muted)] hover:bg-[var(--surface-muted)]')}>
            {v === 'request' ? 'Requisição' : `Resposta${result ? ` · ${result.status}` : ''}`}
          </button>
        ))}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2">
        <section aria-label="Requisição" className={cn('relative min-h-0 flex-col rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)]', view === 'request' ? 'flex' : 'hidden lg:flex')}>
          <Tabs defaultValue="params" className="flex min-h-0 flex-1 flex-col">
            <TabsList aria-label="Partes da requisição" className="m-2 mb-0 flex h-auto w-auto flex-wrap justify-start rounded-xl">
              <TabsTrigger value="params">Params ({editableParams.length})</TabsTrigger>
              <TabsTrigger value="headers">Headers ({ep.headers.length})</TabsTrigger>
              {ep.method !== 'GET' && <TabsTrigger value="body">Body</TabsTrigger>}
              <TabsTrigger value="flow">Fluxo ({flowCount})</TabsTrigger>
              <TabsTrigger value="config">Config</TabsTrigger>
            </TabsList>
            <div className="relative min-h-0 flex-1 overflow-y-auto p-3">
              <TabsContent value="params" className="mt-0">
                {editableParams.length === 0 ? (
                  <p className="text-[12.5px] text-[var(--muted)]">Este endpoint não tem parâmetros. Clique em <strong>Executar</strong>.</p>
                ) : (
                  <table className="w-full text-[12.5px]">
                    <thead><tr className="text-left text-[var(--muted)]"><th className="pb-1.5 font-medium">Nome</th><th className="pb-1.5 font-medium">Onde</th><th className="pb-1.5 font-medium">Valor</th></tr></thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {editableParams.map((p) => {
                        const key = p.sourceKey?.trim() || p.name;
                        return (
                          <tr key={`${p.in}-${p.name}`}>
                            <td className="py-1.5 pr-2 align-middle"><span className="code-block font-medium text-[var(--title)]">{key}</span>{p.required && <span className="ml-1 text-[var(--danger)]" aria-label="obrigatório">*</span>}{p.detected && <span className="ml-1.5 text-[11px] text-[var(--muted)]">(da URL)</span>}</td>
                            <td className="py-1.5 pr-2 align-middle text-[var(--muted)]">{p.in === 'path' ? 'caminho' : 'query'}</td>
                            <td className="py-1.5 align-middle">
                              <Input aria-label={`Valor de ${key}`} className="code-block" placeholder={p.defaultValue || p.type} value={paramValues[key] ?? p.defaultValue ?? ''} onChange={(e) => setParamValues((prev) => ({ ...prev, [key]: e.target.value }))} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                {ep.urlParams.some((p) => p.variableName) && (
                  <p className="mt-3 text-[12px] text-[var(--muted)]"><Lock className="mr-1 inline size-3" />Parâmetros protegidos vêm das Variáveis e não aparecem aqui.</p>
                )}
                {ep.urlParams.some((p) => p.hidden) && (
                  <p className="mt-3 text-[12px] text-[var(--muted)]"><Lock className="mr-1 inline size-3" />Queries padrão ocultas ({ep.urlParams.filter((p) => p.hidden).map((p) => p.name).join(', ')}) são enviadas automaticamente.</p>
                )}
                {pathCount > 0 && <p className="mt-3 text-[12px] text-[var(--muted)]">Os valores de caminho substituem os marcadores destacados na URL.</p>}
              </TabsContent>
              <TabsContent value="headers" className="mt-0">
                {ep.headers.length === 0 ? <p className="text-[12.5px] text-[var(--muted)]">Nenhum header fixo.</p> : (
                  <ul className="divide-y divide-[var(--border)] text-[12.5px]">
                    {ep.headers.map((h, idx) => (
                      <li key={idx} className="flex items-center justify-between gap-2 py-2">
                        <span className="code-block font-medium text-[var(--title)]">{h.name}</span>
                        <span className="code-block truncate text-[var(--muted)]">{h.template ? h.template : h.secret ? '•••••• protegido' : h.value || '(vazio)'}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {hasServiceAuth && <p className="mt-3 text-[12px] text-[var(--muted)]">A autenticação da API {ep.service!.name} é injetada automaticamente.</p>}
              </TabsContent>
              {ep.method !== 'GET' && (
                <TabsContent value="body" className="mt-0">
                  <Textarea aria-label="Corpo JSON" rows={14} className="code-block" placeholder="{}" value={effectiveBody} onChange={(e) => setBodyText(e.target.value)} />
                </TabsContent>
              )}
              <TabsContent value="flow" className="mt-0">
                <ol className="grid gap-2 text-[12.5px]">
                  {hasServiceAuth && (
                    <li className="flex items-center gap-2">
                      <KeyRound className="size-3.5 text-[var(--warning)]" />
                      {ep.service!.authType === 'bearer_token'
                        ? `Injetar Bearer Token de ${ep.service!.name}`
                        : `Renovar autenticação de ${ep.service!.name} (${AUTH_TYPE_LABEL[ep.service!.authType ?? ''] ?? ep.service!.authType}, status ${ep.service!.authStatus ?? 'idle'})`}
                    </li>
                  )}
                  {preHooks.map((h) => <li key={h.id} className="flex items-center gap-2">{h.endpointMethod && <HttpMethodBadge method={h.endpointMethod} />}Antes: <Link className="font-medium hover:underline" href={`/endpoints/${h.endpointId}`}>{h.label || h.endpointName || h.endpointSlug}</Link><span className="text-[var(--muted)]">· se falhar {h.onError === 'abort' ? 'aborta' : 'continua'}</span></li>)}
                  <li className="flex items-center gap-2"><HttpMethodBadge method={ep.method} /><strong>{ep.name}</strong></li>
                  {postHooks.map((h) => <li key={h.id} className="flex items-center gap-2">{h.endpointMethod && <HttpMethodBadge method={h.endpointMethod} />}Depois: <Link className="font-medium hover:underline" href={`/endpoints/${h.endpointId}`}>{h.label || h.endpointName || h.endpointSlug}</Link></li>)}
                </ol>
                <Link href={`/endpoints/${ep.id}/edit`} className="mt-3 inline-block text-[12px] font-medium text-[var(--accent)] hover:underline">Gerenciar pré e pós-chamadas</Link>
              </TabsContent>
              <TabsContent value="config" className="mt-0 grid gap-3 text-[12.5px]">
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
                  <dt className="text-[var(--muted)]">Slug</dt><dd><CodeCopyField value={ep.slug} ariaLabel="Copiar slug" /></dd>
                  <dt className="text-[var(--muted)]">Timeout</dt><dd>{(ep.timeoutMs / 1000).toFixed(0)}s</dd>
                  <dt className="text-[var(--muted)]">Resposta</dt><dd>{ep.responsePolicy === 'redacted_body' ? 'Corpo sanitizado' : 'Só metadados quando há credenciais'}</dd>
                </dl>
                {ep.inputSchema && <details><summary className="font-medium text-[var(--title)]">Schema de entrada</summary><pre className="code-block mt-1 overflow-auto rounded bg-[var(--surface-muted)] p-2 text-[11.5px]">{JSON.stringify(ep.inputSchema, null, 2)}</pre></details>}
                {ep.outputSchema && <details><summary className="font-medium text-[var(--title)]">Schema de saída</summary><pre className="code-block mt-1 overflow-auto rounded bg-[var(--surface-muted)] p-2 text-[11.5px]">{JSON.stringify(ep.outputSchema, null, 2)}</pre></details>}
              </TabsContent>
            </div>
          </Tabs>
        </section>

        <section aria-label="Resposta" className={cn('relative min-h-0 flex-col rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)]', view === 'response' ? 'flex' : 'hidden lg:flex')}>
          <div className="flex min-h-11 shrink-0 flex-wrap items-center gap-2 border-b border-[var(--border)] px-3 py-2 text-[12.5px]">
            <span className="font-semibold text-[var(--title)]">Resposta</span>
            {result && (
              <>
                <Badge variant={result.ok ? 'positive' : 'destructive'}>{result.status} {result.ok ? 'OK' : ''}</Badge>
                <span className="tabular-nums text-[var(--muted)]">{result.durationMs} ms</span>
                {result.contentType && <span className="code-block text-[var(--muted)]">{result.contentType}</span>}
                {result.redacted && <Badge variant="warning">corpo sanitizado</Badge>}
                {result.traceId && <span className="ml-auto"><CodeCopyField value={result.traceId} ariaLabel="Copiar trace" /></span>}
              </>
            )}
          </div>
          <div className="relative min-h-0 flex-1 overflow-auto p-3">
            {testing && <Pending label="Executando a chamada" />}
            {!testing && testError && <ErrorState message={testError} />}
            {!testing && !testError && !result && (
              <p className="text-[13px] text-[var(--muted)]">{editableParams.some((p) => p.required) ? 'Preencha os parâmetros obrigatórios e clique em Executar (Ctrl+Enter).' : 'Clique em Executar (Ctrl+Enter) para ver a resposta.'}</p>
            )}
            {!testing && result && (
              <div className="grid gap-3">
                {result.trace && result.trace.length > 1 && (
                  <ol className="flex flex-wrap gap-1.5 text-[11.5px]">
                    {result.trace.map((t, i) => (
                      <li key={i} className={cn('rounded border px-1.5 py-0.5', t.status === 'error' ? 'border-[var(--danger-border)] text-[var(--danger)]' : 'border-[var(--border)] text-[var(--muted)]')}>
                        {t.label}{t.httpStatus ? ` · ${t.httpStatus}` : ''}{t.durationMs ? ` · ${t.durationMs}ms` : ''}
                      </li>
                    ))}
                  </ol>
                )}
                {result.outcomeUnknown && <p className="text-[12.5px] text-[var(--warning)]">O tempo esgotou depois do envio: a chamada pode ter sido executada no destino.</p>}
                <div className="grid gap-3 xl:grid-cols-2">
                  <BodyPane
                    title="Corpo completo (API)"
                    hint={result.raw ? `${formatBytes(result.raw.bytes)}${result.raw.truncated ? ' · truncado' : ''} · credenciais mascaradas` : undefined}
                    body={result.raw ? result.raw.body : result.body}
                  />
                  <BodyPane
                    title="Enviado ao agente"
                    hint={result.redacted ? agentRedactionReason(result, ep.responsePolicy) : 'após sanitização do endpoint'}
                    body={result.body}
                    warn={Boolean(result.redacted)}
                  />
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function BodyPane({ title, hint, body, warn }: { title: string; hint?: string; body: unknown; warn?: boolean }) {
  const text = body === null || body === undefined || body === '' ? '' : typeof body === 'string' ? body : JSON.stringify(body, null, 2);
  return (
    <div className="flex min-w-0 flex-col rounded-[var(--radius-control)] border border-[var(--border)]">
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-2.5 py-1.5 text-[12px]">
        <span className="font-semibold text-[var(--title)]">{title}</span>
        {hint && <span className={cn('min-w-0', warn ? 'text-[var(--warning)]' : 'text-[var(--muted)]')}>{hint}</span>}
        {text && <span className="ml-auto"><CopyButton value={text} label="Copiar" className="[&>span]:sr-only" /></span>}
      </div>
      <pre className="code-block max-h-[60vh] overflow-auto whitespace-pre-wrap break-all p-2.5 text-[12px] text-[var(--title)]">{text || '(sem corpo)'}</pre>
    </div>
  );
}

function agentRedactionReason(r: RestEndpointTestResult, policy?: string): string {
  if (r.truncated) return 'omitido: resposta acima do limite';
  if (!r.ok) return 'omitido: status sem sucesso';
  if (policy !== 'redacted_body') return 'omitido: política "só metadados" (ative "Corpo sanitizado" em Editar)';
  return 'omitido: a resposta contém uma credencial';
}

function formatBytes(n: number): string {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`;
}

type EditableParam = UrlParamMapping & { detected?: boolean };

/** Parâmetros editáveis: os mapeados (sem variável protegida) mais os marcadores {x} da URL que faltarem. */
function paramsFor(ep: RestEndpointDetail): EditableParam[] {
  const mapped: EditableParam[] = ep.urlParams.filter((p) => !p.variableName && !p.hidden);
  const known = new Set(ep.urlParams.map((p) => p.name));
  const path = ep.url.split('?')[0];
  for (const m of path.matchAll(/\{([A-Za-z0-9_.-]+)\}/g)) {
    if (!known.has(m[1])) {
      known.add(m[1]);
      mapped.push({ name: m[1], in: 'path', sourceKey: '', type: 'string', description: '', required: true, defaultValue: '', detected: true });
    }
  }
  return mapped;
}

/** URL com os marcadores {x} destacados. */
function UrlWithParams({ url }: { url: string }) {
  const parts = url.split(/(\{[^}]+\})/g);
  return <>{parts.map((part, i) => (/^\{[^}]+\}$/.test(part) ? <mark key={i} className="rounded bg-[var(--highlight)]/30 px-0.5 text-[var(--title)]">{part}</mark> : <span key={i}>{part}</span>))}</>;
}
