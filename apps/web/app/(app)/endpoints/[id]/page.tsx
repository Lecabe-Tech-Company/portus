'use client';

import { use, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Play, Plus, Trash2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { CopyButton } from '@/components/copy-button';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Panel, PanelHead } from '@/components/panel';
import { RestEndpointForm } from '@/components/rest-endpoint-form';
import { HttpMethodBadge } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { api, errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import type { RestEndpointDetail, RestEndpointTestResult } from '@/lib/types';

function TestPanel({ ep }: { ep: RestEndpointDetail }) {
  const [paramValues, setParamValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(ep.urlParams.filter(p=>!p.variableName).map((p) => [p.sourceKey || p.name, p.defaultValue || ''])),
  );
  const [extraQuery, setExtraQuery] = useState<{ k: string; v: string }[]>([]);
  const [extraHeaders, setExtraHeaders] = useState<{ k: string; v: string }[]>([]);
  const [bodyText, setBodyText] = useState('');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RestEndpointTestResult | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function runTest(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setResult(null);

    let parsedBody: unknown = undefined;
    if (ep.method !== 'GET' && bodyText.trim()) {
      try {
        parsedBody = JSON.parse(bodyText);
      } catch {
        setErr('Corpo (body) não é um JSON válido.');
        return;
      }
    }

    const pathParams: Record<string, string> = {};
    const query: Record<string, string> = {};
    for (const p of ep.urlParams.filter(p=>!p.variableName)) {
      const key = p.sourceKey || p.name;
      const val = paramValues[key];
      if (val !== undefined && val !== '') {
        if (p.in === 'path') pathParams[key] = val;
        else query[key] = val;
      }
    }
    for (const row of extraQuery) {
      if (row.k.trim()) query[row.k.trim()] = row.v;
    }
    const headers: Record<string, string> = {};
    for (const row of extraHeaders) {
      if (row.k.trim()) headers[row.k.trim()] = row.v;
    }

    setRunning(true);
    try {
      const res = await api.post<RestEndpointTestResult>(`/rest-endpoints/${ep.id}/test`, {
        ...(Object.keys(pathParams).length ? { pathParams } : {}),
        ...(Object.keys(query).length ? { query } : {}),
        ...(parsedBody !== undefined ? { body: parsedBody } : {}),
        ...(Object.keys(headers).length ? { headers } : {}),
      });
      setResult(res);
    } catch (error) {
      setErr(errorMessage(error));
    }
    setRunning(false);
  }

  return (
    <Panel>
      <PanelHead
        title="Testar endpoint"
        description="Executa uma chamada real pela mesma engine usada pela camada MCP (com validação de inputSchema, parâmetros de URL e mesclagem de cabeçalhos)."
      />
      <form onSubmit={runTest} className="grid gap-4 p-5" noValidate>
        {ep.urlParams.some(p=>p.variableName) && <p className="text-[12px] text-[var(--muted)]">Parâmetros vinculados a Variables são preenchidos automaticamente no servidor.</p>}
        {ep.urlParams.some(p=>!p.variableName) && (
          <div className="grid gap-3 sm:grid-cols-2">
            {ep.urlParams.filter(p=>!p.variableName).map((p) => {
              const key = p.sourceKey || p.name;
              return (
                <FormField
                  key={`${p.in}:${p.name}`}
                  id={`test-p-${key}`}
                  label={
                    <span className="inline-flex items-center gap-1.5">
                      <span className="code-block">{key}</span>
                      <Badge variant="outline">{p.in}</Badge>
                      {p.sourceKey && p.sourceKey !== p.name && (
                        <span className="code-block text-[11px] font-normal text-[var(--placeholder)]">→ {p.name}</span>
                      )}
                    </span>
                  }
                  required={p.required}
                  optional={!p.required}
                  hint={p.description || undefined}
                >
                  <Input
                    className="code-block"
                    placeholder={p.defaultValue || p.type}
                    value={paramValues[key] ?? ''}
                    onChange={(e) => setParamValues((prev) => ({ ...prev, [key]: e.target.value }))}
                  />
                </FormField>
              );
            })}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[12.5px] font-medium text-[var(--title)]">Query params extras</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setExtraQuery((q) => [...q, { k: '', v: '' }])}>
                <Plus /> Adicionar
              </Button>
            </div>
            {extraQuery.map((row, idx) => (
              <div key={idx} className="flex gap-1.5">
                <Input className="code-block w-2/5" placeholder="chave" value={row.k} onChange={(e) => setExtraQuery((q) => q.map((r, j) => (j === idx ? { ...r, k: e.target.value } : r)))} />
                <Input className="code-block flex-1" placeholder="valor" value={row.v} onChange={(e) => setExtraQuery((q) => q.map((r, j) => (j === idx ? { ...r, v: e.target.value } : r)))} />
                <IconButton aria-label="Remover" onClick={() => setExtraQuery((q) => q.filter((_, j) => j !== idx))}>
                  <Trash2 />
                </IconButton>
              </div>
            ))}
          </div>

          <div className="grid gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[12.5px] font-medium text-[var(--title)]">Cabeçalhos extras (enriquecimento)</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => setExtraHeaders((h) => [...h, { k: '', v: '' }])}>
                <Plus /> Adicionar
              </Button>
            </div>
            {extraHeaders.map((row, idx) => (
              <div key={idx} className="flex gap-1.5">
                <Input className="code-block w-2/5" placeholder="X-Tenant-Id" value={row.k} onChange={(e) => setExtraHeaders((h) => h.map((r, j) => (j === idx ? { ...r, k: e.target.value } : r)))} />
                <Input className="code-block flex-1" placeholder="valor" value={row.v} onChange={(e) => setExtraHeaders((h) => h.map((r, j) => (j === idx ? { ...r, v: e.target.value } : r)))} />
                <IconButton aria-label="Remover" onClick={() => setExtraHeaders((h) => h.filter((_, j) => j !== idx))}>
                  <Trash2 />
                </IconButton>
              </div>
            ))}
          </div>
        </div>

        {ep.method !== 'GET' && (
          <FormField id="test-body" label="Corpo JSON (body)" optional>
            <Textarea
              rows={5}
              spellCheck={false}
              className="code-block text-[12px]"
              placeholder='{"exemplo": true}'
              value={bodyText}
              onChange={(e) => setBodyText(e.target.value)}
            />
          </FormField>
        )}

        <div className="flex justify-end">
          <Button type="submit" loading={running}>
            <Play /> Executar teste
          </Button>
        </div>

        {err && <ErrorState message={err} />}
        {result && (
          <div className="grid gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)] p-3.5">
            <div className="flex flex-wrap items-center gap-2 text-[12px]">
              <Badge variant={result.ok ? 'positive' : 'destructive'}>HTTP {result.status}</Badge>
              <span className="tabular text-[var(--muted)]">{result.durationMs} ms</span>
              {result.contentType && <span className="code-block text-[var(--placeholder)]">{result.contentType}</span>}
              <span className="code-block ml-auto max-w-full truncate text-[var(--muted)]">{result.url}</span>
            </div>
            <pre className="code-block max-h-96 overflow-auto whitespace-pre-wrap break-words rounded border border-[var(--border)] bg-white p-3 text-[12px] text-[var(--title)]">
              {typeof result.body === 'string' ? result.body : JSON.stringify(result.body, null, 2)}
            </pre>
          </div>
        )}
      </form>
    </Panel>
  );
}

export default function EndpointDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { data: ep, error, loading, reload } = useApi<RestEndpointDetail>(`/rest-endpoints/${id}`);

  const mcpSnippet = useMemo(() => {
    if (!ep) return '';
    const args: Record<string, unknown> = { slug: ep.slug };
    const pathParams = ep.urlParams.filter((p) => p.in === 'path' && !p.variableName);
    const queryParams = ep.urlParams.filter((p) => p.in === 'query' && !p.variableName);
    if (pathParams.length) {
      args.pathParams = Object.fromEntries(pathParams.map((p) => [p.sourceKey || p.name, p.defaultValue || `<${p.type}>`]));
    }
    if (queryParams.length) {
      args.query = Object.fromEntries(queryParams.map((p) => [p.sourceKey || p.name, p.defaultValue || `<${p.type}>`]));
    }
    if (ep.method !== 'GET') {
      args.body = {};
    }
    args.headers = { 'X-Request-Id': 'opcional' };
    return JSON.stringify(
      {
        mcp: 'plugway-rest',
        tool: 'call_api_endpoint',
        arguments: args,
      },
      null,
      2,
    );
  }, [ep]);

  async function remove() {
    const ok = await confirmAction({
      title: `Excluir ${ep?.name}?`,
      description: 'Agentes que chamam este slug via Plugway REST deixarão de encontrá-lo.',
      destructive: true,
      confirmLabel: 'Excluir',
    });
    if (!ok) return;
    try {
      await api.del(`/rest-endpoints/${id}`);
      toast.success('Endpoint REST excluído.');
      router.push('/endpoints');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !ep) return <Skeleton className="h-96 w-full" />;

  return (
    <>
      <PageHeader
        title={ep.name}
        back={{ label: 'Endpoints REST', href: '/endpoints' }}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <HttpMethodBadge method={ep.method} />
            {ep.service && <Badge variant="outline">{ep.service.name}</Badge>}
            <span className="code-block">{ep.slug}</span>·
            <span className="code-block truncate">{ep.url}</span>
            {!ep.enabled && <Badge variant="neutral">Rascunho</Badge>}
          </span>
        }
      >
        <Button variant="destructive-outline" onClick={remove}>
          <Trash2 /> Excluir
        </Button>
      </PageHeader>

      <div className="grid gap-5">
        <Panel>
          <PanelHead
            title="Como o agente chama via MCP"
            description="Chamada usando a tool call_mcp_tool do hub Plugway com o MCP Plugway REST instalado."
          >
            <CopyButton value={mcpSnippet} label="Copiar exemplo" />
          </PanelHead>
          <div className="p-5">
            <pre className="code-block overflow-x-auto rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)] p-3.5 text-[12px] leading-5 text-[var(--title)]">
              {mcpSnippet}
            </pre>
          </div>
        </Panel>

        <TestPanel key={`test-${ep.updatedAt}`} ep={ep} />

        <RestEndpointForm
          key={ep.updatedAt}
          initial={ep}
          onSaved={() => {
            void reload();
          }}
        />

        <p className="flex items-center gap-2 text-[12px] text-[var(--placeholder)]">
          ID {ep.id} <CopyButton value={ep.id} label="Copiar ID" />
        </p>
      </div>
    </>
  );
}
