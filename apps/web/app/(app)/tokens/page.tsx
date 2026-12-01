'use client';

import { useMemo, useState } from 'react';
import { ArrowDown, Search } from 'lucide-react';
import { ErrorState } from '@/components/empty-state';
import { SearchSelect } from '@/components/ui/search-select';
import { PageHeader } from '@/components/page-header';
import { PagedRows } from '@/components/paged-rows';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { KpiStrip } from '@/components/ui/kpi-strip';
import { Panel, PanelHead } from '@/components/panel';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

interface Metrics {
  calls: number;
  errors: number;
  inTokens: number;
  outTokens: number;
  totalTokens: number;
  avgIn: number;
  avgOut: number;
  avgTotal: number;
  p95Out: number;
  maxOut: number;
  avgMs: number;
}
interface TokenStats {
  days: number;
  totals: Metrics & { estimatedShare: number };
  discovery: Metrics;
  execution: Metrics;
  byDay: { day: string; calls: number; inTokens: number; outTokens: number }[];
  byMcp: (Metrics & { mcp: string })[];
  byTool: (Metrics & { mcp: string; tool: string; discovery: boolean })[];
  mcps: string[];
}

const RANGES = [1, 7, 30] as const;
const nf = new Intl.NumberFormat('pt-BR');
const cf = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
const pf = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 0 });
const mcpLabel = (m: string) => (m === '*' ? 'plugway (descoberta)' : m);

type SortKey = 'totalTokens' | 'avgTotal' | 'avgIn' | 'avgOut' | 'p95Out' | 'calls';
const COLUMNS: { key: SortKey; label: string; title: string }[] = [
  { key: 'calls', label: 'Chamadas', title: 'Quantidade de chamadas' },
  { key: 'avgIn', label: 'Média entrada', title: 'Tokens enviados pelo agente, por chamada' },
  { key: 'avgOut', label: 'Média saída', title: 'Tokens devolvidos ao agente, por chamada' },
  { key: 'avgTotal', label: 'Média total', title: 'Entrada + saída, por chamada' },
  { key: 'p95Out', label: 'p95 saída', title: '95% das respostas ficam abaixo disso' },
  { key: 'totalTokens', label: 'Total', title: 'Soma de entrada + saída no período' },
];

function DayBars({ data }: { data: TokenStats['byDay'] }) {
  const max = Math.max(1, ...data.map((d) => d.inTokens + d.outTokens));
  const fmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
  return (
    <div className="px-5 pb-4 pt-5">
      <div className="flex h-40 items-end gap-1" role="img" aria-label={`Tokens por dia: ${data.map((d) => `${d.day} ${d.inTokens + d.outTokens}`).join(', ')}`}>
        {data.map((d) => {
          const total = d.inTokens + d.outTokens;
          return (
            <div
              key={d.day}
              className="group flex h-full flex-1 flex-col justify-end"
              title={`${fmt.format(new Date(d.day))}: ${nf.format(d.inTokens)} entrada · ${nf.format(d.outTokens)} saída · ${nf.format(d.calls)} chamadas${d.calls ? ` · média ${nf.format(Math.round(total / d.calls))}/chamada` : ''}`}
            >
              {total > 0 ? (
                <>
                  <span className="w-full rounded-t-sm bg-[var(--accent)] group-hover:opacity-80" style={{ height: `${Math.max((d.outTokens / max) * 100, 1)}%` }} />
                  <span className="w-full bg-[var(--accent-soft)] group-hover:opacity-80" style={{ height: `${(d.inTokens / max) * 100}%` }} />
                </>
              ) : (
                <span className="h-px w-full bg-[var(--border)]" />
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-[var(--placeholder)]">
        <span>{data[0] && fmt.format(new Date(data[0].day))}</span>
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-[var(--accent-soft)]" aria-hidden="true" /> Entrada</span>
          <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-[var(--accent)]" aria-hidden="true" /> Saída</span>
        </span>
        <span>{data.at(-1) && fmt.format(new Date(data.at(-1)!.day))}</span>
      </div>
    </div>
  );
}

function MetricTable<T extends Metrics>({ rows, label, sort, onSort, empty }: {
  rows: T[];
  label: (r: T) => React.ReactNode;
  sort: SortKey;
  onSort: (k: SortKey) => void;
  empty: string;
}) {
  const sorted = [...rows].sort((a, b) => b[sort] - a[sort]);
  const max = Math.max(1, ...rows.map((r) => r[sort]));
  if (!rows.length) return <p className="px-5 py-8 text-center text-[13px] text-[var(--muted)]">{empty}</p>;
  return (
    <PagedRows key={sort} rows={sorted}>{(visible) => (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Nome</TableHead>
            {COLUMNS.map((c) => (
              <TableHead key={c.key} className="text-right" title={c.title} aria-sort={sort === c.key ? 'descending' : 'none'}>
                <button
                  type="button"
                  onClick={() => onSort(c.key)}
                  className={cn('inline-flex cursor-pointer items-center gap-1 whitespace-nowrap hover:text-[var(--title)]', sort === c.key && 'text-[var(--title)]')}
                >
                  {c.label}
                  {sort === c.key && <ArrowDown className="h-3 w-3" aria-hidden="true" />}
                </button>
              </TableHead>
            ))}
            <TableHead className="text-right">Latência</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {visible.map((r, i) => (
            <TableRow key={i}>
              <TableCell className="min-w-48">
                {label(r)}
                <span className="mt-1 block h-1 rounded-full bg-[var(--surface-muted)]" aria-hidden="true">
                  <span className="block h-1 rounded-full bg-[var(--accent)]" style={{ width: `${(r[sort] / max) * 100}%` }} />
                </span>
              </TableCell>
              {COLUMNS.map((c) => (
                <TableCell key={c.key} className={cn('tabular text-right', sort === c.key ? 'font-medium text-[var(--title)]' : 'text-[var(--text)]')}>
                  {nf.format(r[c.key])}
                </TableCell>
              ))}
              <TableCell className="tabular text-right text-[var(--muted)]">{nf.format(r.avgMs)} ms</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    )}</PagedRows>
  );
}

export default function TokensPage() {
  const [days, setDays] = useState<number>(7);
  const [mcp, setMcp] = useState('');
  const [q, setQ] = useState('');
  const [mcpSort, setMcpSort] = useState<SortKey>('totalTokens');
  const [toolSort, setToolSort] = useState<SortKey>('avgTotal');
  const { data, error, loading, reload } = useApi<TokenStats>(`/stats/tokens?days=${days}${mcp ? `&mcp=${encodeURIComponent(mcp)}` : ''}`);

  const tools = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.byTool ?? []).filter((t) => !s || `${t.mcp} ${t.tool}`.toLowerCase().includes(s));
  }, [data, q]);

  const t = data?.totals;
  return (
    <>
      <PageHeader title="Tokens" description="Compare os tokens enviados e recebidos por conector e ferramenta.">
        <SearchSelect
          aria-label="Filtrar por MCP"
          className="h-8 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--title)]"
          value={mcp}
          onValueChange={setMcp}
        >
          <option value="">Todos os MCPs</option>
          {(data?.mcps ?? (mcp ? [mcp] : [])).map((m) => (
            <option key={m} value={m}>{mcpLabel(m)}</option>
          ))}
        </SearchSelect>
        <div role="group" aria-label="Período" className="inline-flex rounded-[var(--radius-control)] border border-[var(--border)] p-0.5">
          {RANGES.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days === d}
              onClick={() => setDays(d)}
              className={cn(
                'min-h-10 cursor-pointer rounded-md px-3 text-sm font-medium transition-colors',
                days === d ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]' : 'text-[var(--muted)] hover:text-[var(--title)]',
              )}
            >
              {d === 1 ? '24 h' : `${d} dias`}
            </button>
          ))}
        </div>
      </PageHeader>

      {error && <ErrorState message={error} onRetry={reload} />}
      {loading && !data && <Skeleton className="h-96 w-full" />}
      {data && t && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
          <KpiStrip items={[
            { label: "Média por chamada", value: nf.format(t.avgTotal), hint: nf.format(t.avgIn) + " entrada · " + nf.format(t.avgOut) + " saída" },
            { label: "Tokens no período", value: cf.format(t.totalTokens), hint: nf.format(t.calls) + " chamadas" },
            { label: "Saída por descoberta", value: nf.format(data.discovery.avgOut), hint: nf.format(data.discovery.calls) + " chamadas de list_mcp_tools" },
            { label: "Saída por execução", value: nf.format(data.execution.avgOut), hint: "p95 de call_mcp_tool · " + nf.format(data.execution.p95Out) },
          ]} />
          {t.estimatedShare > 0 && (
            <p className="-mt-2 text-[12px] text-[var(--muted)]">
              {pf.format(t.estimatedShare)} das chamadas são anteriores à contagem de tokens e entram estimadas pelo tamanho (~4 bytes por token).
            </p>
          )}

          <Panel>
            <PanelHead title="Tokens por dia" description="Passe o mouse para ver entrada, saída e média por chamada." />
            <DayBars data={data.byDay} />
          </Panel>

          <Tabs defaultValue="connectors" className="min-w-0">
            <TabsList aria-label="Detalhamento dos tokens" className="mb-3 h-10">
              <TabsTrigger value="connectors" className="h-9 text-sm">Por conector</TabsTrigger>
              <TabsTrigger value="tools" className="h-9 text-sm">Por ferramenta</TabsTrigger>
            </TabsList>
            <TabsContent value="connectors">
          <Panel className="overflow-hidden rounded-[var(--radius-card)] border bg-[var(--surface)]">
            <PanelHead className="px-4" title="Consumo por conector" description="Selecione um cabeçalho para ordenar os resultados." />
            <MetricTable
              rows={data.byMcp}
              sort={mcpSort}
              onSort={setMcpSort}
              empty="Nenhuma chamada no período."
              label={(r) => (
                <button type="button" onClick={() => setMcp(r.mcp)} className="code-block cursor-pointer text-left text-[var(--title)] hover:underline" title="Filtrar por este MCP">
                  {mcpLabel(r.mcp)}
                </button>
              )}
            />
          </Panel>

            </TabsContent>
            <TabsContent value="tools">
          <Panel className="overflow-hidden rounded-[var(--radius-card)] border bg-[var(--surface)]">
            <PanelHead className="px-4" title="Consumo por ferramenta" description="Ordene pelas médias para identificar respostas grandes.">
              <div className="relative w-56">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]" aria-hidden="true" />
                <Input type="search" aria-label="Buscar tool" placeholder="Buscar tool" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
            </PanelHead>
            <MetricTable
              key={q + mcp + days}
              rows={tools}
              sort={toolSort}
              onSort={setToolSort}
              empty={q ? 'Nenhuma tool com esse nome.' : 'Nenhuma chamada no período.'}
              label={(r) => (
                <span className="code-block text-[var(--title)]">
                  <span className="text-[var(--muted)]">{r.mcp === '*' ? 'plugway' : r.mcp}.</span>
                  {r.tool}
                  {r.discovery && <span className="ml-1.5 font-sans text-[11px] text-[var(--muted)]">descoberta{r.mcp !== '*' ? ` em ${r.mcp}` : ''}</span>}
                </span>
              )}
            />
          </Panel>
            </TabsContent>
          </Tabs>
        </div>
      )}
    </>
  );
}
