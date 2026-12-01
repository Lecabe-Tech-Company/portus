'use client';

import Link from 'next/link';
import { PagedRows } from '@/components/paged-rows';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { KpiStrip } from '@/components/ui/kpi-strip';
import { Panel, PanelHead } from '@/components/panel';
import { ErrorState } from '@/components/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import type { Usage } from '@/lib/types';
import { cn } from '@/lib/utils';

const nf = new Intl.NumberFormat('pt-BR');
const pf = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });

function ms(v: number) {
  return v >= 1000 ? `${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s` : `${nf.format(v)} ms`;
}

function Bars({ data }: { data: Usage['byDay'] }) {
  const max = Math.max(1, ...data.map((d) => d.calls));
  const fmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });
  return (
    <div className="px-5 pb-4 pt-5">
      <div className="flex h-36 items-end gap-1" role="img" aria-label={`Chamadas por dia: ${data.map((d) => `${d.day} ${d.calls}`).join(', ')}`}>
        {data.map((d) => {
          const okH = ((d.calls - d.errors) / max) * 100;
          const errH = (d.errors / max) * 100;
          return (
            <div key={d.day} className="group relative flex h-full flex-1 flex-col justify-end" title={`${fmt.format(new Date(d.day))}: ${d.calls} chamadas, ${d.errors} erros`}>
              {d.errors > 0 && <span className="w-full rounded-t-sm bg-[var(--danger)]" style={{ height: `${errH}%` }} />}
              <span className={cn('w-full bg-[var(--accent)] transition-opacity group-hover:opacity-80', d.errors ? '' : 'rounded-t-sm')} style={{ height: `${okH}%` }} />
              {!d.calls && <span className="h-px w-full bg-[var(--border)]" />}
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-[var(--placeholder)]">
        <span>{data[0] && fmt.format(new Date(data[0].day))}</span>
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-[var(--accent)]" aria-hidden="true" /> OK</span>
          <span className="flex items-center gap-1"><i className="h-2 w-2 rounded-sm bg-[var(--danger)]" aria-hidden="true" /> Erros</span>
        </span>
        <span>{data.at(-1) && fmt.format(new Date(data.at(-1)!.day))}</span>
      </div>
    </div>
  );
}

export function UsageOverview({ days, compact }: { days: number; compact?: boolean }) {
  const { data, error, loading, reload } = useApi<Usage>(`/stats/usage?days=${days}`);
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !data) return <Skeleton className="h-72 w-full" />;
  const t = data.totals;
  const inst = data.installations;
  const peakCalls = Math.max(1, ...data.topTools.map((row) => row.calls));
  const unhealthy = (inst.error ?? 0) + (inst.needs_auth ?? 0);

  return (
    <div className="grid gap-5">
      <KpiStrip items={[
        { label: "Chamadas no período", value: nf.format(t.calls), hint: days === 1 ? "Últimas 24 horas" : "Últimos " + days + " dias" },
        { label: "Taxa de erro", value: t.calls ? pf.format(t.errorRate) : "—", tone: t.errorRate > 0.05 ? "danger" : undefined, hint: nf.format(t.errors) + " com erro" },
        { label: "Latência mediana", value: t.calls ? ms(t.p50Ms) : "—", hint: t.calls ? "p95 · " + ms(t.p95Ms) : "Sem chamadas" },
        { label: "MCPs saudáveis", value: nf.format(inst.ok ?? 0) + "/" + nf.format(Object.values(inst).reduce((a, b) => a + (b ?? 0), 0)),
          tone: unhealthy ? "danger" : undefined, hint: unhealthy ? <Link href="/installations" className="text-[var(--danger)] hover:underline">{unhealthy} precisam de atenção</Link> : data.activeGrants + " credenciais ativas" },
      ]} />
      <div className={cn("grid items-start gap-4", !compact && "lg:grid-cols-2")}>
      <Panel>
        <PanelHead title="Chamadas por dia"><Link href="/logs" className="text-sm text-[var(--accent)] hover:underline">Abrir histórico</Link></PanelHead>
        <Bars data={data.byDay} />
      </Panel>

      {!compact && (
        <Tabs defaultValue="tools" className="min-w-0 overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2">
            <h2 className="font-semibold">Volume de chamadas</h2>
            <TabsList aria-label="Agrupar chamadas por" className="h-10"><TabsTrigger value="tools" className="h-9">Ferramentas</TabsTrigger><TabsTrigger value="mcps" className="h-9">Conectores</TabsTrigger></TabsList>
          </div>
          <TabsContent value="tools">
            {data.topTools.length ? (
              <PagedRows rows={data.topTools}>{(visible) => <ul className="divide-y divide-[var(--border)]">
                {visible.map((r) => (
                  <li key={r.mcp + r.tool} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-2 text-sm">
                    <span className="code-block min-w-0 truncate text-[var(--title)]">
                      <span className="text-[var(--muted)]">{r.mcp}.</span>
                      {r.tool}
                    </span>
                    <span className="tabular shrink-0 text-[var(--muted)]">
                      {nf.format(r.calls)}
                      {r.errors > 0 && <span className="ml-2 text-[var(--danger)]">{nf.format(r.errors)} erros</span>}
                    </span>
                    <div aria-hidden="true" className="col-span-full h-1 overflow-hidden rounded-full bg-[var(--surface-muted)]"><div className="h-full bg-[var(--chart-1)]" style={{ width: (100 * r.calls / peakCalls) + "%" }} /></div>
                  </li>
                ))}
              </ul>}</PagedRows>
            ) : (
              <p className="px-5 py-8 text-center text-[13px] text-[var(--muted)]">Nenhuma chamada no período.</p>
            )}
          </TabsContent>
          <TabsContent value="mcps">
            {data.byMcp.length ? (
              <PagedRows rows={data.byMcp}>{(visible) => <ul className="divide-y divide-[var(--border)]">
                {visible.map((r) => {
                  const rate = r.calls ? r.errors / r.calls : 0;
                  return (
                    <li key={r.mcp} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                      <span className="code-block min-w-0 [overflow-wrap:anywhere] text-[var(--title)]">{r.mcp}</span>
                      <span className="tabular flex shrink-0 items-center gap-3 text-[var(--muted)]">
                        <span>{nf.format(r.calls)} chamadas</span>
                        <span>{ms(r.avgMs)} méd.</span>
                        <span
                          className={cn(
                            'inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium',
                            rate > 0.1 ? 'bg-[var(--danger-soft)] text-[var(--danger)]' : rate > 0.02 ? 'bg-[var(--warning-soft)] text-[var(--warning)]' : 'bg-[var(--positive-soft)] text-[var(--positive)]',
                          )}
                        >
                          {rate > 0.1 ? 'Instável' : rate > 0.02 ? 'Atenção' : 'Saudável'}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>}</PagedRows>
            ) : (
              <p className="px-5 py-8 text-center text-[13px] text-[var(--muted)]">Nenhuma chamada no período.</p>
            )}
          </TabsContent>
        </Tabs>
      )}
      </div>
    </div>
  );
}
