'use client';

import Link from 'next/link';
import { use, useMemo, useState } from 'react';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { api, errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import type { RestEndpointDetail, RestEndpointTestResult } from '@/lib/types';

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

    for (const p of ep.urlParams) {
      if (p.variableName) continue;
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
      router.push(ep.serviceId ? `/endpoints/services/${ep.serviceId}` : '/endpoints');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  if (epApi.error) return <ErrorState message={epApi.error} onRetry={epApi.reload} />;
  if (epApi.loading || !ep) return <Skeleton className="h-96 w-full" />;

  const hasServiceAuth = Boolean(ep.service?.authType && ep.service.authType !== 'none' && ep.useServiceAuth !== false);
  const preHooks = ep.hooks?.pre ?? [];
  const postHooks = ep.hooks?.post ?? [];
  const editableParams = ep.urlParams.filter((p) => !p.variableName);

  return (
    <>
      <PageHeader
        title={
          <span className="inline-flex flex-wrap items-center gap-2.5">
            <HttpMethodBadge method={ep.method} />
            <span className="min-w-0 [overflow-wrap:anywhere]">{ep.name}</span>
            {ep.enabled ? <Badge variant="positive">Ativo</Badge> : <Badge variant="neutral">Rascunho</Badge>}
          </span>
        }
        breadcrumbs={[
          { label: 'APIs', href: '/endpoints' },
          ep.service
            ? { label: ep.service.name, href: `/endpoints/services/${ep.service.id}` }
            : { label: 'Sem API vinculada', href: '/endpoints/services/unassigned' },
          { label: ep.name },
        ]}
        description={ep.description || 'Inspecione o fluxo de execução, parâmetros e execute testes ao vivo neste endpoint.'}
      >
        <Button variant="destructive-outline" onClick={remove}>
          <Trash2 /> Excluir
        </Button>
        <Button asChild>
          <Link href={`/endpoints/${ep.id}/edit`}>
            <Pencil /> Editar endpoint
          </Link>
        </Button>
      </PageHeader>

      {/* Identificação rápida (somente leitura) */}
      <section className="mb-6 flex flex-wrap items-center gap-3 border-b border-[var(--border)] pb-4 text-[12.5px]">
        <CodeCopyField value={ep.url} ariaLabel="Copiar URL do endpoint" className="max-w-full" />
        <CodeCopyField value={ep.slug} ariaLabel="Copiar slug do endpoint" />
        <span className="inline-flex items-center gap-1 text-[var(--muted)]">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" /> Timeout {(ep.timeoutMs / 1000).toFixed(0)}s
        </span>
        <span className="inline-flex items-center gap-1 text-[var(--muted)]">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Política: {ep.responsePolicy === 'redacted_body' ? 'Corpo sanitizado' : 'Somente metadados (quando sensível)'}
        </span>
      </section>

      {/* Pipeline de Execução: Pré-chamadas -> Chamada Principal -> Pós-chamadas */}
      <section className="mb-8 border-b border-[var(--border)] pb-6">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-[14.5px] font-semibold text-[var(--title)]">Fluxo de execução</h2>
            <p className="text-[12.5px] text-[var(--muted)]">
              Chamadas prévias (autenticação e pré-requisitos), execução principal e pós-chamadas configuradas.
            </p>
          </div>
          <Link
            href={`/endpoints/${ep.id}/edit`}
            className="text-[12px] font-medium text-[var(--accent)] hover:underline"
          >
            Gerenciar pré/pós-chamadas em Editar
          </Link>
        </div>

        <div className="grid gap-4 lg:grid-cols-3">
          {/* Pré-chamadas */}
          <div className="border-l-2 border-[#F4B13B] pl-3.5">
            <p className="eyebrow mb-2">1. Pré-chamadas</p>
            {!hasServiceAuth && preHooks.length === 0 ? (
              <p className="text-[12.5px] text-[var(--muted)]">Nenhuma chamada prévia configurada.</p>
            ) : (
              <ul className="space-y-2">
                {hasServiceAuth && (
                  <li className="flex items-start gap-2 text-[12.5px]">
                    <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--warning)]" aria-hidden="true" />
                    <div>
                      <p className="font-medium text-[var(--title)]">
                        Verificar / renovar autenticação da API ({ep.service!.name})
                      </p>
                      <p className="text-[11.5px] text-[var(--muted)]">
                        {AUTH_TYPE_LABEL[ep.service!.authType ?? ''] ?? ep.service!.authType} · status:{' '}
                        <strong>{ep.service!.authStatus ?? 'idle'}</strong>
                      </p>
                    </div>
                  </li>
                )}
                {preHooks.map((h) => (
                  <li key={h.id} className="flex items-start gap-2 text-[12.5px]">
                    {h.endpointMethod && <HttpMethodBadge method={h.endpointMethod} />}
                    <div className="min-w-0">
                      <Link
                        href={`/endpoints/${h.endpointId}`}
                        className="font-medium text-[var(--title)] hover:underline"
                      >
                        {h.label || h.endpointName || h.endpointSlug || 'Endpoint auxiliar'}
                      </Link>
                      <p className="text-[11.5px] text-[var(--muted)]">
                        Se falhar: {h.onError === 'abort' ? 'abortar execução' : 'continuar'}
                        {h.params && Object.keys(h.params).length > 0
                          ? ` · ${Object.keys(h.params).length} param(s)`
                          : ''}
                      </p>
                      {h.extract && h.extract.length > 0 && (
                        <ul className="mt-1 space-y-0.5">
                          {h.extract.map((ext, i) => (
                            <li key={i} className="code-block text-[11px] text-[var(--accent)]">
                              {ext.fromPath} → {ext.target}:{ext.targetName}
                              {ext.prefix ? ` (${ext.prefix.trim()}…)` : ''}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Chamada Principal */}
          <div className="border-l-2 border-[var(--accent)] pl-3.5">
            <p className="eyebrow mb-2">2. Chamada principal</p>
            <div className="flex items-center gap-2">
              <HttpMethodBadge method={ep.method} />
              <span className="font-semibold text-[var(--title)]">{ep.name}</span>
            </div>
            <p className="code-block mt-1 break-all text-[12px] text-[var(--muted)]">{ep.url}</p>
            {ep.headers.length > 0 && (
              <p className="mt-1.5 text-[11.5px] text-[var(--muted)]">
                {ep.headers.length} header{ep.headers.length > 1 ? 's' : ''} configurado{ep.headers.length > 1 ? 's' : ''}
              </p>
            )}
          </div>

          {/* Pós-chamadas */}
          <div className="border-l-2 border-[var(--border-strong)] pl-3.5">
            <p className="eyebrow mb-2">3. Pós-chamadas</p>
            {postHooks.length === 0 ? (
              <p className="text-[12.5px] text-[var(--muted)]">Nenhuma pós-chamada configurada.</p>
            ) : (
              <ul className="space-y-2">
                {postHooks.map((h) => (
                  <li key={h.id} className="flex items-start gap-2 text-[12.5px]">
                    {h.endpointMethod && <HttpMethodBadge method={h.endpointMethod} />}
                    <div className="min-w-0">
                      <Link
                        href={`/endpoints/${h.endpointId}`}
                        className="font-medium text-[var(--title)] hover:underline"
                      >
                        {h.label || h.endpointName || h.endpointSlug || 'Endpoint auxiliar'}
                      </Link>
                      <p className="text-[11.5px] text-[var(--muted)]">
                        Executa após resposta 2xx · se falhar: {h.onError === 'abort' ? 'reportar erro' : 'continuar'}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Playground de Teste ao Vivo (esquerda: inputs, direita: resposta + trace) */}
      <section className="mb-8 grid gap-8 border-b border-[var(--border)] pb-8 lg:grid-cols-2 lg:gap-0 lg:divide-x lg:divide-[var(--border)]">
        <form onSubmit={runTest} className="space-y-4 lg:pr-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--title)]">Testar endpoint</h2>
              <p className="text-[12.5px] text-[var(--muted)]">
                Execute uma chamada real passando parâmetros e corpo de teste.
              </p>
            </div>
            <Button type="submit" loading={testing} disabled={!ep.enabled}>
              <Play className="h-3.5 w-3.5" /> Executar teste
            </Button>
          </div>

          {!ep.enabled && (
            <p className="text-[12.5px] text-[var(--warning)]">
              Este endpoint está em rascunho. Ative-o em Editar para poder testá-lo.
            </p>
          )}

          {editableParams.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {editableParams.map((p) => {
                const key = p.sourceKey?.trim() || p.name;
                return (
                  <FormField
                    key={`${p.in}-${p.name}`}
                    id={`test-param-${key}`}
                    label={`${key} (${p.in})`}
                    required={p.required}
                    hint={p.multiple ? 'Separe múltiplos valores por vírgula' : p.description || undefined}
                  >
                    <Input
                      className="code-block"
                      placeholder={p.defaultValue || p.type}
                      value={paramValues[key] ?? p.defaultValue ?? ''}
                      onChange={(e) => setParamValues((prev) => ({ ...prev, [key]: e.target.value }))}
                    />
                  </FormField>
                );
              })}
            </div>
          )}

          {ep.method !== 'GET' && (
            <FormField id="test-body" label="Corpo da requisição (JSON)" optional>
              <Textarea
                rows={8}
                className="code-block"
                placeholder="{}"
                value={effectiveBody}
                onChange={(e) => setBodyText(e.target.value)}
              />
            </FormField>
          )}

          {editableParams.length === 0 && ep.method === 'GET' && (
            <p className="text-[12.5px] text-[var(--muted)]">
              Este endpoint GET não exige parâmetros de entrada. Clique em <strong>Executar teste</strong>.
            </p>
          )}
        </form>

        <div className="space-y-4 lg:pl-8">
          <h2 className="text-[15px] font-semibold text-[var(--title)]">Resultado & Trace</h2>

          {testError && <ErrorState message={testError} />}

          {!result && !testError && (
            <p className="py-8 text-[13px] text-[var(--muted)]">
              Os detalhes da resposta HTTP e o rastreamento das pré/pós-chamadas aparecerão aqui após o teste.
            </p>
          )}

          {result && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <Badge variant={result.ok ? 'positive' : 'destructive'}>
                  HTTP {result.status}
                </Badge>
                <span className="tabular font-medium text-[var(--title)]">{result.durationMs} ms</span>
                {result.contentType && <span className="code-block text-[12px] text-[var(--muted)]">{result.contentType}</span>}
                {result.redacted && <Badge variant="warning">Corpo omitido/sanitizado</Badge>}
              </div>

              {result.trace && result.trace.length > 0 && (
                <div className="space-y-1.5 border-y border-[var(--border)] py-3">
                  <p className="eyebrow">Etapas executadas</p>
                  <ol className="space-y-1.5">
                    {result.trace.map((step, i) => (
                      <li key={i} className="flex items-center gap-2 text-[12.5px]">
                        {step.status === 'ok' ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--positive)]" aria-hidden="true" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
                        )}
                        <Badge variant="outline" className="uppercase">
                          {step.phase === 'service_auth' ? 'auth' : step.phase}
                        </Badge>
                        <span className="font-medium text-[var(--title)]">{step.label}</span>
                        {step.detail && <span className="text-[var(--muted)]">· {step.detail}</span>}
                        {step.durationMs !== undefined && (
                          <span className="tabular ml-auto text-[11.5px] text-[var(--muted)]">{step.durationMs} ms</span>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              <pre className="code-block max-h-96 overflow-auto rounded-[var(--radius-card)] border border-[#1E4B47] bg-[#0A2523] p-4 text-[#F2E6D6]">
                {result.body === null || result.body === undefined
                  ? result.redacted
                    ? '// Resposta ocultada pela política de segurança (endpoint usa credenciais sensíveis).'
                    : '// Sem corpo na resposta.'
                  : typeof result.body === 'string'
                    ? result.body
                    : JSON.stringify(result.body, null, 2)}
              </pre>
            </div>
          )}
        </div>
      </section>

      {/* Especificação técnica somente leitura (Headers, Parâmetros e Schemas) */}
      <section className="grid gap-8 lg:grid-cols-2">
        <div>
          <h3 className="mb-3 text-[14px] font-semibold text-[var(--title)]">
            Parâmetros ({ep.urlParams.length})
          </h3>
          {ep.urlParams.length === 0 ? (
            <p className="text-[12.5px] text-[var(--muted)]">Nenhum parâmetro de URL mapeado.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
              {ep.urlParams.map((p, idx) => (
                <li key={idx} className="flex flex-wrap items-center gap-2 py-2.5 text-[12.5px]">
                  <Badge variant="outline">{p.in}</Badge>
                  <span className="code-block font-medium text-[var(--title)]">{p.name}</span>
                  <span className="text-[var(--muted)]">{p.type}</span>
                  {p.multiple && <Badge variant="info">array</Badge>}
                  {p.required && <Badge variant="warning">obrigatório</Badge>}
                  {p.variableName && (
                    <Badge variant="golden" className="gap-1">
                      <Lock className="h-3 w-3" /> {`{{variables.${p.variableName}}}`}
                    </Badge>
                  )}
                  {p.description && <span className="w-full text-[12px] text-[var(--muted)]">{p.description}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h3 className="mb-3 text-[14px] font-semibold text-[var(--title)]">
            Cabeçalhos ({ep.headers.length})
          </h3>
          {ep.headers.length === 0 ? (
            <p className="text-[12.5px] text-[var(--muted)]">Nenhum cabeçalho fixo configurado.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
              {ep.headers.map((h, idx) => (
                <li key={idx} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[12.5px]">
                  <span className="code-block font-medium text-[var(--title)]">{h.name}</span>
                  <span className="code-block text-[var(--muted)]">
                    {h.template ? h.template : h.secret ? '•••••••• (protegido)' : h.value || '(vazio)'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {(ep.inputSchema || ep.outputSchema) && (
        <section className="mt-8 grid gap-6 border-t border-[var(--border)] pt-6 lg:grid-cols-2">
          {ep.inputSchema && (
            <div>
              <h3 className="mb-2 text-[13.5px] font-semibold text-[var(--title)]">Schema de Input</h3>
              <pre className="code-block max-h-64 overflow-auto rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-3 text-[11.5px] text-[var(--title)]">
                {JSON.stringify(ep.inputSchema, null, 2)}
              </pre>
            </div>
          )}
          {ep.outputSchema && (
            <div>
              <h3 className="mb-2 text-[13.5px] font-semibold text-[var(--title)]">Schema de Output</h3>
              <pre className="code-block max-h-64 overflow-auto rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-3 text-[11.5px] text-[var(--title)]">
                {JSON.stringify(ep.outputSchema, null, 2)}
              </pre>
            </div>
          )}
        </section>
      )}
    </>
  );
}
