'use client';

import { useState } from 'react';
import { DailyCallsChart, DailyChart } from '@/components/daily-chart';
import { Segment } from '@/components/ui/segment';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCompact, formatNumber, formatPercent, type ConnectorIndex } from './format';
import { MetricTable } from './metric-table';
import type { TokenStats, UsageStats } from './types';
import { UsageFacts } from './usage-facts';
import { UsageMap } from './usage-map';
import { connectorRows, grantColumns, grantRows, mapItems, metricColumns, toolRows, type Dimension, type Measure } from './usage-rows';
import type { UsageData } from './use-usage';

const LABELS: Record<Dimension, string> = { connectors: 'Consumo por conector', tools: 'Consumo por ferramenta', grants: 'Consumo por conexão' };

export function UsagePanel({ data, tokens, query, periodText, connectors, onPickConnector }: {
  data: UsageData;
  tokens: TokenStats;
  query: string;
  periodText: string;
  connectors: ConnectorIndex;
  onPickConnector: (mcp: string) => void;
}) {
  const [dimension, setDimension] = useState<Dimension>('connectors');
  const [measure, setMeasure] = useState<Measure>('calls');
  const [view, setView] = useState<'charts' | 'table'>('charts');
  const { totals } = tokens;
  // Conexão só tem contagem de chamadas no servidor, sem tokens.
  const shown = dimension === 'grants' ? 'calls' : measure;
  const pick = (mcp: string) => { onPickConnector(mcp); setDimension('tools'); };
  const grants = grantRows(data.usage, query);
  const metrics = dimension === 'tools' ? toolRows(tokens, connectors, query) : connectorRows(tokens, connectors, query, pick);
  const empty = query ? 'Nada com esse nome no período.' : dimension === 'grants' && !data.usage ? 'O registro deste conector não separa por conexão.' : 'Nenhuma chamada no período.';
  const items = dimension === 'grants' ? mapItems(grants, 'calls') : mapItems(metrics, shown, dimension === 'connectors' ? pick : undefined);

  return (
    <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1">
      <div className="shrink-0">
        <p className="flex flex-wrap items-baseline gap-x-4 text-[14px] leading-6 text-[var(--muted)]">
          <strong className="display text-[40px] leading-10 tabular-nums text-[var(--title)] lg:text-[48px] lg:leading-[48px]">{formatNumber(totals.calls)}</strong>
          <span className="min-w-0">{totals.calls === 1 ? 'chamada' : 'chamadas'} e {formatCompact(totals.totalTokens)} de tokens {periodText}. O Plugway não vê o modelo nem o custo.</span>
        </p>
        {totals.estimatedShare > 0 && (
          <p className="mt-1 text-[12px] text-[var(--muted)]">{formatPercent(totals.estimatedShare)} das chamadas são anteriores à contagem e entram estimadas pelo tamanho, cerca de 4 bytes por token.</p>
        )}
      </div>
      <UsageFacts tokens={tokens} usage={data.usage} installations={data.installations} />
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <Segment label="Agrupar por" value={dimension} onChange={setDimension} options={[{ value: 'connectors', label: 'Conectores' }, { value: 'tools', label: 'Ferramentas' }, { value: 'grants', label: 'Conexões' }]} />
        <Segment label="Medir em" value={shown} onChange={setMeasure} disabled={dimension === 'grants'} options={[{ value: 'calls', label: 'Chamadas' }, { value: 'tokens', label: 'Tokens' }]} />
        <Segment label="Mostrar como" value={view} onChange={setView} className="sm:ml-auto" options={[{ value: 'charts', label: 'Gráficos' }, { value: 'table', label: 'Tabela' }]} />
      </div>
      {view === 'table' && (dimension === 'grants'
        ? <MetricTable key="grants" rows={grants} columns={grantColumns} label={LABELS.grants} empty={empty} resetKey={query} />
        : <MetricTable key={`${dimension}-${shown}`} rows={metrics} columns={metricColumns(shown)} label={LABELS[dimension]} empty={empty} resetKey={query} />)}
      {view === 'charts' && (
        <>
          {items.length
            ? <UsageMap key={dimension} items={items} unit={shown === 'calls' ? 'chamadas' : 'tokens'} label={LABELS[dimension]} />
            : <p role="status" className="grid min-h-40 flex-1 place-items-center text-[13px] text-[var(--muted)]">{empty}</p>}
          <DailyUsage measure={shown} tokens={tokens} usage={data.usage} />
        </>
      )}
    </div>
  );
}

function DailyUsage({ measure, tokens, usage }: { measure: Measure; tokens: TokenStats; usage?: UsageStats }) {
  // Sem o recorte de chamadas por dia, só os tokens têm a divisão certa.
  if (measure === 'calls' && usage) return <DailyCallsChart data={usage.byDay} />;
  return <DailyChart tokens data={tokens.byDay.map((row) => ({ ...row, first: row.inTokens, second: row.outTokens }))} />;
}

export function UsageSkeleton() {
  return (
    <div role="status" aria-label="Carregando consumo" className="flex flex-col gap-4 lg:min-h-0 lg:flex-1">
      <Skeleton className="h-12 w-full max-w-xl shrink-0" />
      <div className="grid shrink-0 grid-cols-2 gap-6 sm:grid-cols-3 xl:grid-cols-6">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-16" />)}</div>
      <Skeleton className="h-8 w-80 max-w-full shrink-0" />
      <Skeleton className="min-h-40 flex-1" />
      <Skeleton className="h-28 shrink-0" />
    </div>
  );
}
