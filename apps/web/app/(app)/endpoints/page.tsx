'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Search, Webhook } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { HttpMethodBadge } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { relativeTime, useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import type { HttpMethod, InstallationSummary, RestEndpointSummary, Template } from '@/lib/types';

const METHODS: (HttpMethod | 'all')[] = ['all', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

function EndpointTile({ ep }: { ep: RestEndpointSummary }) {
  return (
    <Link
      href={`/endpoints/${ep.id}`}
      className={cn(
        'flex h-full flex-col gap-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-white p-4 transition-colors hover:border-[var(--accent)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]',
        !ep.enabled && 'opacity-70',
      )}
    >
      <div className="flex items-start gap-2.5">
        <HttpMethodBadge method={ep.method} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-medium text-[var(--title)]">{ep.name}</span>
          <span className="code-block block truncate text-[11.5px] text-[var(--muted)]">{ep.slug}</span>
        </span>
        {!ep.enabled && <Badge variant="neutral">Desativado</Badge>}
      </div>
      <p className="code-block line-clamp-2 min-h-10 break-all text-[12px] leading-5 text-[var(--muted)]">{ep.url}</p>
      {ep.description && <p className="line-clamp-2 text-[12.5px] leading-5 text-[var(--text)]">{ep.description}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1 text-[11.5px] text-[var(--muted)]">
        {ep.urlParamsCount > 0 && <Badge variant="outline">{ep.urlParamsCount} param{ep.urlParamsCount > 1 ? 's' : ''}</Badge>}
        {ep.headerCount > 0 && <Badge variant="outline">{ep.headerCount} header{ep.headerCount > 1 ? 's' : ''}</Badge>}
        {ep.hasInputSchema && <Badge variant="outline">input</Badge>}
        {ep.hasOutputSchema && <Badge variant="outline">output</Badge>}
        <span className="ml-auto text-[11.5px] text-[var(--placeholder)]">{relativeTime(ep.updatedAt)}</span>
      </div>
    </Link>
  );
}

export default function EndpointsPage() {
  const { data, error, loading, reload } = useApi<RestEndpointSummary[]>('/rest-endpoints');
  const installs = useApi<InstallationSummary[]>('/installations');
  const catalog = useApi<Template[]>('/catalog');
  const [q, setQ] = useState('');
  const [method, setMethod] = useState<HttpMethod | 'all'>('all');

  const restInstall = useMemo(
    () => installs.data?.find((i) => i.transport === 'builtin' || i.template?.slug === 'plugway-rest') ?? null,
    [installs.data],
  );
  const restTemplate = useMemo(
    () => catalog.data?.find((t) => t.transport === 'builtin' || t.slug === 'plugway-rest') ?? null,
    [catalog.data],
  );

  const counts = useMemo(() => {
    const c: Partial<Record<HttpMethod, number>> = {};
    for (const ep of data ?? []) c[ep.method] = (c[ep.method] ?? 0) + 1;
    return c;
  }, [data]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data ?? []).filter(
      (ep) =>
        (method === 'all' || ep.method === method) &&
        (!term || `${ep.name} ${ep.slug} ${ep.url} ${ep.description}`.toLowerCase().includes(term)),
    );
  }, [data, q, method]);

  return (
    <>
      <PageHeader
        title="Endpoints REST"
        description="Cadastre APIs REST com mapeamento de URL (path/query), schemas de input/output e cabeçalhos padrões para seus agentes chamarem via MCP."
        action={{ label: 'Novo endpoint', href: '/endpoints/new' }}
      />

      {installs.data && (
        restInstall ? (
          <div className="mb-5 flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-white px-4 py-3 text-[13px]">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--positive)]" aria-hidden="true" />
            <span className="min-w-0 flex-1 text-[var(--text)]">
              MCP <code className="code-block font-medium text-[var(--title)]">{restInstall.slug}</code> instalado — lembre-se de liberá-lo nas suas{' '}
              <Link href="/credentials" className="font-medium text-[var(--accent)] hover:underline">Credenciais</Link> para os agentes executarem estes endpoints.
            </span>
            <Button variant="outline" size="sm" asChild>
              <Link href={`/installations/${restInstall.id}`}>
                Abrir MCP <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        ) : (
          <div className="mb-5 flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-4 py-3 text-[13px]">
            <Webhook className="h-4 w-4 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
            <span className="min-w-0 flex-1 text-[var(--title)]">
              Instale a tool oficial <strong>Plugway REST</strong> do catálogo para expor seus endpoints aos agentes por trás de{' '}
              <code className="code-block">list_mcp_tools</code> e <code className="code-block">call_mcp_tool</code>.
            </span>
            <Button size="sm" asChild>
              <Link href={restTemplate ? `/installations/new?template=${restTemplate.id}` : '/catalog'}>
                Instalar Plugway REST
              </Link>
            </Button>
          </div>
        )
      )}

      {error && <ErrorState message={error} onRetry={reload} />}
      {loading && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, k) => (
            <Skeleton key={k} className="h-40" />
          ))}
        </div>
      )}
      {data && !data.length && (
        <EmptyState
          icon={Webhook}
          title="Nenhum endpoint REST ainda"
          description="Salve sua primeira API com URL, parâmetros, cabeçalhos e schemas de entrada/saída para o Plugway executar as requisições por você."
          action={
            <Button asChild>
              <Link href="/endpoints/new">Criar o primeiro endpoint</Link>
            </Button>
          }
        />
      )}
      {data && data.length > 0 && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]" aria-hidden="true" />
              <Input
                type="search"
                aria-label="Buscar endpoint"
                placeholder="Buscar por nome, slug ou URL"
                className="pl-8"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <div role="radiogroup" aria-label="Filtrar por método" className="flex flex-wrap gap-1.5">
              {METHODS.filter((m) => m === 'all' || counts[m]).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={method === m}
                  onClick={() => setMethod(m)}
                  className={cn(
                    'h-8 cursor-pointer rounded-full border px-3 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]',
                    method === m
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                      : 'border-[var(--border)] bg-white text-[var(--text)] hover:bg-[var(--surface-muted)]',
                  )}
                >
                  {m === 'all' ? 'Todos' : m}{' '}
                  <span className="tabular text-[var(--muted)]">{m === 'all' ? data.length : counts[m]}</span>
                </button>
              ))}
            </div>
          </div>

          {filtered.length ? (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {filtered.map((ep) => (
                <li key={ep.id}>
                  <EndpointTile ep={ep} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-10 text-center text-[13px] text-[var(--muted)]">Nenhum endpoint com esse filtro.</p>
          )}
        </>
      )}
    </>
  );
}
