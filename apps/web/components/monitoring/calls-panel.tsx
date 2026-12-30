'use client';

import { useMemo, useState } from 'react';
import { ScrollText } from 'lucide-react';
import { EmptyState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { relativeTime, useApi } from '@/lib/hooks';
import type { CallLog } from '@/lib/types';
import { CallDetail } from './call-detail';
import { CallScatter, type TimeRange } from './call-scatter';
import { CallTable } from './call-table';
import { connectorName, formatDuration, formatNumber, plain, type ConnectorIndex } from './format';
import { momentLabel, PERIODS, since } from './periods';
import { QuietScene } from './quiet-scene';
import type { UsageStats } from './types';
import type { CallFilters, Calls } from './use-calls';

const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];

function summary(calls: CallLog[]) {
  if (!calls.length) return '';
  const problems = calls.filter((call) => call.status !== 'ok').length;
  return ` ${problems ? `${formatNumber(problems)} com problema` : 'Nenhuma com problema'}, metade respondeu em até ${formatDuration(median(calls.map((call) => call.durationMs)))}.`;
}

/** Total do período quando nem todas as chamadas foram carregadas. O servidor não separa este total por resultado. */
function useWindowTotal({ installationId, grantId, status }: CallFilters, { complete, until }: Calls, length: number) {
  const query = new URLSearchParams({ from: new Date(until - length).toISOString(), to: new Date(until).toISOString() });
  if (installationId) query.set('installationId', installationId);
  if (grantId) query.set('grantId', grantId);
  return useApi<UsageStats>(complete || status || !until ? null : `/stats/usage?${query}`).data?.totals.calls;
}

export function CallsPanel({ data, calls, filters, query, connectors, onClear, onWiden }: {
  data: Calls;
  calls: CallLog[];
  filters: CallFilters;
  query: string;
  connectors: ConnectorIndex;
  onClear: () => void;
  /** Troca para o período mais longo, quando o atual está vazio. */
  onWiden: () => void;
}) {
  const [range, setRange] = useState<TimeRange | null>(null);
  const [hovered, setHovered] = useState('');
  const [openId, setOpenId] = useState('');
  const period = PERIODS[filters.period];
  const total = useWindowTotal(filters, data, period.ms);
  const term = plain(query);
  const listed = useMemo(
    () => (term ? calls.filter((call) => plain(`${call.tool} ${connectorName(call.mcp, connectors)} ${call.grantName ?? ''} ${call.id}`).includes(term)) : calls),
    [calls, term, connectors],
  );
  const shown = useMemo(
    () => (range ? listed.filter((call) => { const at = Date.parse(call.createdAt); return at >= range[0] && at <= range[1]; }) : listed),
    [listed, range],
  );
  const filtered = Boolean(filters.installationId || filters.grantId || filters.status || term);
  const length = data.until - data.from;
  const canLoadOlder = !data.complete && !listed.length;

  if (!calls.length && !data.previous && !filtered && data.complete) {
    return <QuietScene title="Nenhuma chamada ainda" text="Cada pedido dos agentes vira um ponto aqui, com a duração e o resultado." />;
  }

  const scope = range ? `das ${momentLabel(range[0], length)} às ${momentLabel(range[1], length)}`
    : data.complete ? period.text
    : `mais recentes${total ? ` das ${formatNumber(total)}` : ''} ${period.text}, desde ${since(data.from)}`;

  return (
    <div className="flex flex-col lg:min-h-0 lg:flex-1">
      <p className="mb-3 flex min-h-8 shrink-0 flex-wrap items-baseline gap-x-3 gap-y-1 text-[13px] text-[var(--muted)]">
        <strong className="display text-[24px] leading-8 tabular-nums text-[var(--title)] max-sm:w-full">{formatNumber(shown.length)}</strong>
        <span aria-live="polite" className="min-w-0 lg:flex-1">{shown.length === 1 ? 'chamada' : 'chamadas'} {scope}.{summary(shown)}{!range && data.complete && shown.length > 1 && ' Arraste no gráfico para escolher um período.'}</span>
        {range && <Button variant="link" size="sm" onClick={() => setRange(null)}>Limpar o período</Button>}
        {filtered && <Button variant="link" size="sm" onClick={onClear}>Limpar filtros</Button>}
      </p>
      {listed.length > 0 && (
        <CallScatter calls={listed} from={data.from} until={data.until} steps={period.steps} range={range} onRange={setRange} hovered={hovered} onHover={setHovered} onOpen={setOpenId} />
      )}
      {shown.length > 0 ? (
        <CallTable calls={shown} connectors={connectors} resetKey={[JSON.stringify(filters), term, range?.join('-')].join('|')} hovered={hovered} onHover={setHovered} onOpen={setOpenId}
          older={data.complete || range ? undefined : { load: data.loadOlder, busy: data.busy }} />
      ) : (
        <EmptyState icon={ScrollText} title={listed.length ? 'Nenhuma chamada neste trecho' : `Nenhuma chamada ${filtered ? 'com esses filtros' : ''} ${period.text}`.replace(/\s+/g, ' ')}
          description={listed.length ? 'Escolha outro trecho do gráfico.' : canLoadOlder ? `Procurei nas ${formatNumber(calls.length)} mais recentes.` : data.previous ? `A última foi ${relativeTime(data.previous.createdAt)}.` : 'Mude o período ou os filtros.'}
          action={canLoadOlder ? <Button loading={data.busy} onClick={data.loadOlder}>Procurar nas mais antigas</Button>
            : data.previous && filters.period !== '30d' && !listed.length ? <Button onClick={onWiden}>Ver 30 dias</Button> : undefined} />
      )}
      <CallDetail call={calls.find((call) => call.id === openId)} connectors={connectors} onClose={() => setOpenId('')} />
    </div>
  );
}

export function CallsSkeleton() {
  return (
    <div role="status" aria-label="Carregando chamadas" className="flex flex-col gap-2 lg:min-h-0 lg:flex-1 lg:overflow-hidden">
      <Skeleton className="mb-1 h-8 w-full max-w-md shrink-0" />
      <Skeleton className="mb-8 ml-12 h-[clamp(144px,calc(27vh-32px),288px)] shrink-0" />
      {Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="h-7 shrink-0" />)}
    </div>
  );
}
