import { KpiStrip } from '@/components/ui/kpi-strip';
import { Skeleton } from '@/components/ui/skeleton';
import { formatCompact, formatDuration, formatInteger, formatPercent } from './format';
import { USAGE_DAYS, type ConnectorUsage } from './use-connector-usage';

const LABELS = ['Chamadas', 'Taxa de sucesso', 'Tempo de resposta', 'Tokens'];

/** Os quatro números da semana. Sem chamadas, a taxa e o tempo não existem e aparecem com um traço. */
export function ConnectorMetrics({ totals }: { totals: ConnectorUsage['totals'] }) {
  if (!totals) return <MetricsSkeleton />;
  const { calls, errors, p95Ms, totalTokens } = totals;
  const none = calls === 0;
  return (
    <section aria-label={`Últimos ${USAGE_DAYS} dias`} className="mt-4 shrink-0">
      <KpiStrip
        items={[
          { label: LABELS[0], value: formatInteger(calls), hint: `nos últimos ${USAGE_DAYS} dias` },
          { label: LABELS[1], value: none ? '–' : formatPercent(calls - errors, calls), hint: none ? 'sem chamadas no período' : errors ? `${formatInteger(errors)} com erro` : 'nenhum erro' },
          { label: LABELS[2], value: none ? '–' : formatDuration(p95Ms), hint: none ? 'sem chamadas no período' : 'ou menos em 95% das chamadas' },
          { label: LABELS[3], value: formatCompact(totalTokens), hint: none ? 'sem chamadas no período' : `cerca de ${formatInteger(Math.round(totalTokens / calls))} por chamada` },
        ]}
      />
    </section>
  );
}

export function MetricsSkeleton() {
  return (
    <div aria-hidden="true" className="mt-4 grid shrink-0 grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
      {LABELS.map((label) => (
        <div key={label} className="border-t border-[var(--border-field)] pt-2">
          <Skeleton className="h-4 w-24" /><Skeleton className="mt-2 h-8 w-28" /><Skeleton className="mt-2 h-3 w-32 max-w-full" />
        </div>
      ))}
    </div>
  );
}
