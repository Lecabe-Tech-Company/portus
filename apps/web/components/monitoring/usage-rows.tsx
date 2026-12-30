import { formatDuration, formatNumber, formatPercent, connectorName, plain, type ConnectorIndex } from './format';
import type { MetricColumn } from './metric-table';
import type { MapItem } from './usage-map';
import type { Metrics, TokenStats, UsageStats } from './types';

export type Dimension = 'connectors' | 'tools' | 'grants';
export type Measure = 'calls' | 'tokens';

export type MetricRow = Metrics & { id: string; name: React.ReactNode; text: string; mcp: string };
export type GrantRow = { id: string; name: string; calls: number; errors: number; share: number };

/** Taxa de erro que já pede atenção e a que já é instabilidade. */
const errorTone = (rate: number) => (rate > 0.1 ? 'text-[var(--danger)]' : rate > 0.02 ? 'text-[var(--warning)]' : undefined);

function Errors({ calls, errors }: { calls: number; errors: number }) {
  const rate = calls ? errors / calls : 0;
  return <span className={errorTone(rate)}>{formatNumber(errors)}{errors > 0 && ` (${formatPercent(rate)})`}</span>;
}

const errorColumn = { id: 'errors', label: 'Com erro', title: 'Chamadas sem sucesso e a parte delas no total', value: (row: { errors: number }) => row.errors, render: (row: { calls: number; errors: number }) => <Errors {...row} /> };

const metric = (id: keyof Metrics, label: string, title: string): MetricColumn<MetricRow> => ({ id, label, title, value: (row) => row[id], render: (row) => formatNumber(row[id]) });

const calls = metric('calls', 'Chamadas', 'Quantidade de chamadas');
const tokenColumns = [
  metric('totalTokens', 'Tokens', 'Soma de entrada e saída no período'),
  metric('avgIn', 'Média de entrada', 'Tokens enviados pelo agente, por chamada'),
  metric('avgOut', 'Média de saída', 'Tokens devolvidos ao agente, por chamada'),
  metric('avgTotal', 'Média total', 'Entrada e saída, por chamada'),
  metric('p95Out', 'p95 de saída', '95% das respostas ficam abaixo disso'),
];
const duration: MetricColumn<MetricRow> = { id: 'avgMs', label: 'Tempo médio', title: 'Duração média de uma chamada', value: (row) => row.avgMs, render: (row) => formatDuration(row.avgMs) };

/** A primeira coluna é a medida escolhida, para a tabela abrir ordenada por ela. */
export const metricColumns = (measure: Measure): MetricColumn<MetricRow>[] =>
  measure === 'calls' ? [calls, errorColumn, ...tokenColumns, duration] : [tokenColumns[0], calls, errorColumn, ...tokenColumns.slice(1), duration];

export const grantColumns: MetricColumn<GrantRow>[] = [
  { id: 'calls', label: 'Chamadas', title: 'Quantidade de chamadas', value: (row) => row.calls, render: (row) => formatNumber(row.calls) },
  errorColumn,
  { id: 'share', label: 'Parte do total', title: 'Parte das chamadas do período', value: (row) => row.share, render: (row) => formatPercent(row.share) },
];

const matches = (text: string, query: string) => !query || plain(text).includes(plain(query));

export function connectorRows(tokens: TokenStats, connectors: ConnectorIndex, query: string, onPick: (mcp: string) => void): MetricRow[] {
  return tokens.byMcp.flatMap((row) => {
    const text = connectorName(row.mcp, connectors);
    if (!matches(`${text} ${row.mcp}`, query)) return [];
    return [{ ...row, id: row.mcp, text, name: <button type="button" title="Ver só este conector" onClick={() => onPick(row.mcp)} className="min-h-0! text-left hover:underline [overflow-wrap:anywhere]">{text}</button> }];
  });
}

export function toolRows(tokens: TokenStats, connectors: ConnectorIndex, query: string): MetricRow[] {
  return tokens.byTool.flatMap((row) => {
    const connector = connectorName(row.mcp, connectors);
    if (!matches(`${row.tool} ${connector} ${row.mcp}`, query)) return [];
    return [{
      ...row,
      id: `${row.discovery}/${row.mcp}/${row.tool}`,
      text: row.tool,
      name: (
        <span className="[overflow-wrap:anywhere]">
          <span className="font-mono text-[12.5px]">{row.tool}</span>
          <span className="ml-2 text-[12px] text-[var(--muted)]">{connector}{row.discovery ? ', descoberta' : ''}</span>
        </span>
      ),
    }];
  });
}

export function grantRows(usage: UsageStats | undefined, query: string): GrantRow[] {
  return (usage?.byGrant ?? []).filter((row) => matches(row.grantName, query)).map((row) => ({ ...row, id: row.grantId ?? 'none', name: row.grantId ? row.grantName : 'Sem conexão' }));
}

export function mapItems(rows: (MetricRow | GrantRow)[], measure: Measure, onPick?: (mcp: string) => void): MapItem[] {
  return rows.map((row) => 'mcp' in row
    ? { id: row.id, name: row.text, value: measure === 'calls' ? row.calls : row.totalTokens, onPick: onPick && (() => onPick(row.mcp)) }
    : { id: row.id, name: row.name, value: row.calls });
}
