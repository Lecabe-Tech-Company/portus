'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { useConnectors } from '@/components/connectors/use-connectors';
import { ErrorState } from '@/components/empty-state';
import { AlertStrip } from '@/components/overview/alert-strip';
import { alertsOf } from '@/components/overview/alerts';
import { ConnectorsHealth, HealthSkeleton } from '@/components/overview/connectors-health';
import { ConsumptionChart } from '@/components/overview/consumption-chart';
import { currentStep, FirstSteps } from '@/components/overview/first-steps';
import { Indicators, IndicatorsSkeleton } from '@/components/overview/indicators';
import { OverviewFiltersBar } from '@/components/overview/overview-filters';
import { OverviewSearch } from '@/components/overview/overview-search';
import { TopConsumers } from '@/components/overview/top-consumers';
import { defaultFilters, periodText, type Measure } from '@/components/overview/types';
import { useOverview } from '@/components/overview/use-overview';
import { PageHeader } from '@/components/page-header';
import { PlatformConnect } from '@/components/platform-connect';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import { PLATFORMS, type PlatformId } from '@/lib/platforms';
import type { Grant } from '@/lib/types';
import { cn } from '@/lib/utils';

const POLL_MS = 15_000;

/** Agentes que já entraram e ainda têm acesso, pelo nome com que se apresentaram. */
const connectedPlatforms = (grants: Grant[]) => new Set<PlatformId>(
  grants.filter((grant) => !grant.revokedAt).flatMap((grant) => PLATFORMS.find(({ client }) => client?.test(grant.clientName ?? grant.name))?.id ?? []),
);

export default function OverviewPage() {
  const me = useMe();
  const connectors = useConnectors();
  const grants = useApi<Grant[]>('/grants', { pollMs: POLL_MS });
  const [filters, setFilters] = useState(defaultFilters);
  const [measure, setMeasure] = useState<Measure>('calls');
  const { usage, previous, error, busy, refresh } = useOverview(filters);

  const { installed, available } = connectors;
  const ready = !connectors.loading && Boolean(grants.data);
  const alerts = useMemo(() => alertsOf(me, installed, grants.data ?? []), [me, installed, grants.data]);
  const connected = useMemo(() => connectedPlatforms(grants.data ?? []), [grants.data]);
  const step = ready ? currentStep(installed.length, grants.data!) : null;

  // A primeira chamada tira a conta dos primeiros passos: o uso lido antes dela ainda está zerado.
  const wasStarting = useRef(false);
  const { reload: reloadConnectors } = connectors;
  useEffect(() => {
    if (step !== null) wasStarting.current = true;
    else if (ready && wasStarting.current) {
      wasStarting.current = false;
      void refresh(reloadConnectors);
    }
  }, [step, ready, refresh, reloadConnectors]);

  const failure = connectors.error ?? grants.error ?? error;
  const retry = () => void refresh(connectors.reload, grants.reload);

  return (
    <MotionConfig reducedMotion="user">
      <PageHeader title="Visão geral" description="Alertas, uso e saúde dos seus conectores." search={<OverviewSearch installed={installed} available={available} />}>
        {ready && step === null && (
          <>
            <OverviewFiltersBar filters={filters} onChange={setFilters} connectors={installed.map(({ installation }) => installation)} grants={grants.data!} busy={busy} />
            <Button size="icon" variant="outline" className="border-[var(--border-field)] bg-[var(--surface)]" aria-label="Atualizar dados" title="Atualizar dados" disabled={busy} onClick={retry}><RefreshCw className={cn(busy && 'animate-spin')} aria-hidden="true" /></Button>
          </>
        )}
        <Button variant="outline" asChild className="max-lg:hidden"><Link href="/installations?tab=all">Explorar conectores</Link></Button>
      </PageHeader>

      {failure && <ErrorState message={failure} onRetry={retry} className="mb-4 shrink-0" />}
      {step !== null && <FirstSteps step={step} installed={installed} available={available} />}
      {step === null && !failure && (
        <div aria-busy={busy} className="flex flex-1 flex-col gap-4 lg:-mx-1 lg:min-h-0 lg:overflow-y-auto lg:px-1 lg:[scrollbar-width:thin] [@media(max-height:740px)]:gap-2.5 [@media(min-height:860px)]:gap-6">
          {ready && <AlertStrip alerts={alerts} />}
          <section aria-labelledby="connect" className="shrink-0">
            <h2 id="connect" className="mb-2 text-[16px] leading-6 text-[var(--title)]">Conectar ao Plugway</h2>
            <PlatformConnect popover connected={connected} />
          </section>
          {usage ? <Indicators usage={usage} previous={previous} period={filters.period} /> : <IndicatorsSkeleton />}
          <div className="grid flex-1 gap-x-8 gap-y-4 lg:min-h-[232px] lg:grid-cols-[4fr_3fr] min-[1400px]:grid-cols-[3fr_2fr]">
            {usage ? (
              <>
                <ConsumptionChart usage={usage} measure={measure} onMeasure={setMeasure} busy={busy} text={periodText(filters)} />
                <TopConsumers usage={usage} measure={measure} />
              </>
            ) : <><ChartSkeleton /><ChartSkeleton /></>}
          </div>
          {ready && usage ? <ConnectorsHealth connectors={installed} usage={usage} /> : <HealthSkeleton />}
        </div>
      )}
    </MotionConfig>
  );
}

const ChartSkeleton = () => (
  <div aria-hidden="true" className="flex min-h-52 flex-col gap-3 border-t border-[var(--border-field)] pt-3">
    <div className="flex justify-between"><Skeleton className="h-6 w-32" /><Skeleton className="h-8 w-40" /></div>
    <Skeleton className="flex-1" />
  </div>
);
