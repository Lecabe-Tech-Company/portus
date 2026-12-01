'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollText } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Panel } from '@/components/panel';
import { CallStatusBadge } from '@/components/status';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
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

export default function LogsPage() {
  const installs = useApi<InstallationSummary[]>('/installations');
  const grants = useApi<Grant[]>('/grants');
  const [filters, setFilters] = useState({ installationId: '', grantId: '', status: '' });
  const [items, setItems] = useState<CallLog[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const request = useRef(0);
  const [ready, setReady] = useState(false);
  const filtered = Boolean(filters.installationId || filters.grantId || filters.status);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setFilters({
      installationId: params.get('installationId') ?? '',
      grantId: params.get('grantId') ?? '',
      status: params.get('status') ?? '',
    });
    setReady(true);
  }, []);

  const load = useCallback(async (before?: string) => {
    const current = ++request.current;
    const qs = new URLSearchParams(Object.entries(filters).filter(([, value]) => value));
    if (before) qs.set('before', before);
    qs.set('limit', '50');
    setLoadingMore(Boolean(before));
    try {
      const page = await api.get<Page>(`/logs?${qs}`);
      if (current !== request.current) return;
      setItems((prev) => before ? [...(prev ?? []), ...page.items] : page.items);
      setNext(page.nextBefore);
      setError(null);
    } catch (err) {
      if (current === request.current) setError(errorMessage(err));
    } finally {
      if (current === request.current) setLoadingMore(false);
    }
  }, [filters]);

  useEffect(() => {
    if (!ready) return;
    setItems(null);
    setNext(null);
    setError(null);
    void load();
    return () => { request.current++; };
  }, [load, ready]);

  function updateFilters(value: typeof filters) {
    const url = new URL(window.location.href);
    for (const [key, item] of Object.entries(value)) {
      if (item) url.searchParams.set(key, item);
      else url.searchParams.delete(key);
    }
    window.history.replaceState(window.history.state, '', url);
    setFilters(value);
  }
  const set = (key: keyof typeof filters) => (e: React.ChangeEvent<HTMLSelectElement>) =>
    updateFilters({ ...filters, [key]: e.target.value });
  const clear = () => updateFilters({ installationId: '', grantId: '', status: '' });

  return (
    <>
      <PageHeader title="Chamadas" description="Cada call_mcp_tool feita pelos seus agentes. Só metadados, guardados por 30 dias." />
      <div className="mb-4 flex flex-wrap gap-2">
        <select aria-label="MCP" className={selectCls} value={filters.installationId} onChange={set('installationId')}>
          <option value="">Todos os MCPs</option>
          {installs.data?.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </select>
        <select aria-label="Credencial" className={selectCls} value={filters.grantId} onChange={set('grantId')}>
          <option value="">Todas as credenciais</option>
          {grants.data?.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
        </select>
        <select aria-label="Status" className={selectCls} value={filters.status} onChange={set('status')}>
          <option value="">Todos os status</option>
          <option value="ok">OK</option>
          <option value="tool_error">Erro da tool</option>
          <option value="upstream_error">Falha no MCP</option>
          <option value="timeout">Timeout</option>
          <option value="denied">Negado</option>
        </select>
        {(filters.installationId || filters.grantId || filters.status) && (
          <Button variant="ghost" onClick={clear}>Limpar filtros</Button>
        )}
      </div>
      {error && <ErrorState message={error} onRetry={() => load()} />}
      {!items && !error && <Skeleton className="h-72 w-full" />}
      {items && !items.length && (
        <Panel>
          <EmptyState icon={ScrollText} title={filtered ? "Nenhuma chamada com esses filtros" : "Nenhuma chamada registrada"} description={filtered ? "Altere os filtros para consultar outras chamadas." : "As chamadas aparecem aqui quando um agente usa uma ferramenta."} />
        </Panel>
      )}
      {items && items.length > 0 && (
        <Panel>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Quando</TableHead>
                <TableHead>Ferramenta</TableHead>
                <TableHead>Credencial</TableHead>
                <TableHead className="text-right">Duração</TableHead>
                <TableHead className="text-right" title="Tokens enviados pelo agente">Tokens entrada</TableHead>
                <TableHead className="text-right" title="Tokens devolvidos ao agente">Tokens saída</TableHead>
                <TableHead className="text-right">Resposta</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="whitespace-nowrap text-[var(--muted)]">{formatDate(l.createdAt)}</TableCell>
                  <TableCell>
                    <span className="code-block text-[var(--title)]">
                      <span className="text-[var(--muted)]">{l.mcp === '*' ? 'plugway' : l.mcp}.</span>{l.tool}
                    </span>
                    {l.discovery && <span className="ml-1.5 text-[11px] text-[var(--muted)]">descoberta</span>}
                    {l.error && (
                      <details className="mt-1 max-w-md text-xs text-[var(--danger)]">
                        <summary className="cursor-pointer py-1">Ver erro</summary>
                        <p className="whitespace-pre-wrap break-words py-1">{l.error}</p>
                      </details>
                    )}
                  </TableCell>
                  <TableCell className="text-[var(--muted)]">{l.grantName ?? '—'}</TableCell>
                  <TableCell className="tabular text-right">{l.durationMs} ms</TableCell>
                  <TableCell className="tabular text-right">{tokens(l.inputTokens, l.requestBytes)}</TableCell>
                  <TableCell className="tabular text-right">{tokens(l.outputTokens, l.responseBytes)}</TableCell>
                  <TableCell className="tabular text-right text-[var(--muted)]">{bytes(l.responseBytes)}</TableCell>
                  <TableCell><CallStatusBadge status={l.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {next && (
            <div className="border-t border-[var(--border)] p-3 text-center">
              <Button variant="outline" loading={loadingMore} onClick={() => void load(next)}>
                Carregar mais
              </Button>
            </div>
          )}
        </Panel>
      )}
    </>
  );
}
