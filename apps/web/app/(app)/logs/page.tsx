'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ScrollText } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { SearchSelect } from '@/components/ui/search-select';
import { PageHeader } from '@/components/page-header';
import { Panel } from '@/components/panel';
import { CallStatusBadge } from '@/components/status';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ChevronDown } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { formatDate, useApi } from '@/lib/hooks';
import type { CallLog, Grant, InstallationSummary } from '@/lib/types';

type Page = { items: CallLog[]; nextBefore: string | null };

const selectCls = 'h-8 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--title)]';

function bytes(n: number) {
  return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
}

/** Tokens contados; registro antigo sem contagem mostra estimativa (~bytes/4) com "~". */
function tokens(count: number | null | undefined, bytesCount: number) {
  const nf = new Intl.NumberFormat('pt-BR');
  return count == null ? <span className="text-[var(--muted)]" title="Estimado pelo tamanho">~{nf.format(Math.ceil(bytesCount / 4))}</span> : nf.format(count);
}

function Logs() {
  const installs = useApi<InstallationSummary[]>('/installations');
  const grants = useApi<Grant[]>('/grants');
  const params = useSearchParams();
  const filters = useMemo(() => ({
    installationId: params.get('installationId') ?? '',
    grantId: params.get('grantId') ?? '',
    status: params.get('status') ?? '',
  }), [params]);
  const [items, setItems] = useState<CallLog[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const [pageIndex, setPageIndex] = useState(0);
  const request = useRef(0);
  const filtered = Boolean(filters.installationId || filters.grantId || filters.status);

  const load = useCallback(async (before?: string) => {
    const current = ++request.current;
    const qs = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    if (before) qs.set('before', before);
    qs.set('limit', '10');
    setLoadingMore(Boolean(before));
    try {
      const page = await api.get<Page>(`/logs?${qs}`);
      if (current !== request.current) return;
      setItems((prev) => before ? [...(prev ?? []), ...page.items] : page.items);
      setNext(page.nextBefore);
      if (before && page.items.length) setPageIndex((index) => index + 1);
      setError(null);
    } catch (err) {
      if (current === request.current) setError(errorMessage(err));
    } finally {
      if (current === request.current) setLoadingMore(false);
    }
  }, [filters]);

  useEffect(() => {
    setPageIndex(0);
    setItems(null);
    setNext(null);
    setError(null);
    void load();
    return () => { request.current++; };
  }, [load]);

  function updateFilters(value: typeof filters) {
    const url = new URL(window.location.href);
    for (const [key, item] of Object.entries(value)) {
      if (item) url.searchParams.set(key, item);
      else url.searchParams.delete(key);
    }
    window.history.replaceState(null, '', url);
  }
  const set = (key: keyof typeof filters) => (value: string) =>
    updateFilters({ ...filters, [key]: value });
  const clear = () => updateFilters({ installationId: '', grantId: '', status: '' });

  const visible = items?.slice(pageIndex * 10, pageIndex * 10 + 10) ?? [];
  const cachedNext = Boolean(items && items.length > (pageIndex + 1) * 10);
  const ok = visible.filter((call) => call.status === "ok").length;

  return (
    <>
      <PageHeader title="Chamadas" description="Cada call_mcp_tool feita pelos seus agentes. Metadados disponíveis por 30 dias." />
      <div className="mb-4 flex flex-wrap gap-2">
        <SearchSelect aria-label="MCP" className={selectCls} value={filters.installationId} onValueChange={set('installationId')}>
          <option value="">Todos os MCPs</option>
          {installs.data?.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </SearchSelect>
        <SearchSelect aria-label="Credencial" className={selectCls} value={filters.grantId} onValueChange={set('grantId')}>
          <option value="">Todas as credenciais</option>
          {grants.data?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </SearchSelect>
        <SearchSelect aria-label="Status" className={selectCls} value={filters.status} onValueChange={set('status')}>
          <option value="">Todos os status</option>
          <option value="ok">OK</option>
          <option value="tool_error">Erro da tool</option>
          <option value="upstream_error">Falha no MCP</option>
          <option value="timeout">Timeout</option>
          <option value="denied">Negado</option>
        </SearchSelect>
        {(filters.installationId || filters.grantId || filters.status) && (
          <Button variant="ghost" onClick={clear}>Limpar filtros</Button>
        )}
      </div>
      {error && <ErrorState message={error} onRetry={() => load(items?.length && next ? next : undefined)} />}
      {!items && !error && <Skeleton className="h-72 w-full" />}
      {items && !items.length && (
        <Panel>
          <EmptyState icon={ScrollText} title={filtered ? "Nenhuma chamada com esses filtros" : "Nenhuma chamada registrada"} description={filtered ? "Altere os filtros para consultar outras chamadas." : "As chamadas aparecem aqui quando um agente usa uma ferramenta."} />
        </Panel>
      )}
      {items && items.length > 0 && (
        <section aria-label="Registros de chamadas" className="overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)]">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
            <h2 className="text-base font-semibold">Histórico de chamadas</h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
              <span className="flex h-2 w-16 overflow-hidden rounded-full bg-[var(--warning)]" aria-hidden="true"><i className="bg-[var(--positive)]" style={{ width: (100 * ok / visible.length) + "%" }} /></span>
              Nesta página · {ok} OK · {visible.length - ok} sem sucesso
            </div>
          </header>
          <ul className="divide-y divide-[var(--border)]">
            {visible.map((l) => <li key={l.id}>
              <details className="group">
                <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-[var(--surface-muted)] [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 basis-full break-words text-sm font-medium text-[var(--title)] sm:flex-1"><span className="text-[var(--muted)]">{l.mcp === "*" ? "plugway" : l.mcp}.</span>{l.tool}</span>
                  <time dateTime={l.createdAt} className="tabular text-xs text-[var(--muted)]">{formatDate(l.createdAt)}</time>
                  <span className="tabular text-xs">{l.durationMs} ms</span><CallStatusBadge status={l.status} />
                  <ChevronDown className="ml-auto size-4 text-[var(--muted)] group-open:rotate-180" aria-hidden="true" />
                </summary>
                <div className="bg-[var(--surface-muted)] px-4 py-3">
                  <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-5 [&_dt]:text-xs [&_dt]:text-[var(--muted)]">
                    <div><dt>Credencial</dt><dd>{l.grantName ?? "—"}</dd></div>
                    <div><dt>Operação</dt><dd>{l.discovery ? "Descoberta" : "Execução"}</dd></div>
                    <div><dt>Tokens de entrada</dt><dd>{tokens(l.inputTokens, l.requestBytes)}</dd></div>
                    <div><dt>Tokens de saída</dt><dd>{tokens(l.outputTokens, l.responseBytes)}</dd></div>
                    <div><dt>Resposta</dt><dd>{bytes(l.responseBytes)}</dd></div>
                  </dl>
                  {l.error && <p className="mt-3 whitespace-pre-wrap [overflow-wrap:anywhere] text-sm text-[var(--danger)]">{l.error}</p>}
                </div>
              </details>
            </li>)}
          </ul>
          <nav aria-label="Páginas do histórico" className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] px-4 py-2.5">
            <span aria-live="polite" className="text-xs text-[var(--muted)]">Registros {pageIndex * 10 + 1}–{pageIndex * 10 + visible.length}</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={loadingMore || !pageIndex} onClick={() => setPageIndex(pageIndex - 1)}>Anterior</Button>
              <Button variant="outline" size="sm" loading={loadingMore} disabled={!cachedNext && !next} onClick={() => cachedNext ? setPageIndex(pageIndex + 1) : next && void load(next)}>Próxima</Button>
            </div>
          </nav>
        </section>
      )}
    </>
  );
}

export default function LogsPage() {
  return <Suspense fallback={<Skeleton className="h-72 w-full" />}><Logs /></Suspense>;
}
