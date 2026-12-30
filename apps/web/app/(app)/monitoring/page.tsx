'use client';

import { Suspense, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { ErrorState } from '@/components/empty-state';
import { CallsPanel, CallsSkeleton } from '@/components/monitoring/calls-panel';
import { indexConnectors } from '@/components/monitoring/format';
import { CallFiltersBar, UsageFiltersBar } from '@/components/monitoring/monitoring-filters';
import { PERIODS } from '@/components/monitoring/periods';
import { QuietScene } from '@/components/monitoring/quiet-scene';
import { UsagePanel, UsageSkeleton } from '@/components/monitoring/usage-panel';
import { useCalls } from '@/components/monitoring/use-calls';
import { useMonitoringParams, type MonitoringTab } from '@/components/monitoring/use-monitoring-params';
import { useUsage } from '@/components/monitoring/use-usage';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { SearchField } from '@/components/ui/search-field';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useApi } from '@/lib/hooks';
import type { Grant, InstallationSummary } from '@/lib/types';

const DAY_MS = 86_400_000;
const content = 'max-lg:flex-none';

function Monitoring() {
  const params = useMonitoringParams();
  const { tab, period, installationId, grantId, status, update } = params;
  const [query, setQuery] = useState('');
  const installations = useApi<InstallationSummary[]>('/installations');
  const grants = useApi<Grant[]>('/grants');
  const connectors = useMemo(() => indexConnectors(installations.data), [installations.data]);
  const isCalls = tab === 'calls';

  const filters = { installationId, grantId, status, period };
  const calls = useCalls(filters, isCalls);

  // O endereço guarda o id do conector; o consumo de tokens é filtrado pelo identificador dele.
  const mcp = params.mcp || (installations.data?.find((item) => item.id === installationId)?.slug ?? '');
  const waitingConnector = Boolean(installationId) && !installations.data && !installations.error;
  const usage = useUsage({ days: PERIODS[period].ms / DAY_MS, mcp, installationId: connectors.get(mcp)?.id }, !isCalls && !waitingConnector);
  const pickConnector = (slug: string) => {
    const id = connectors.get(slug)?.id;
    update(id ? { installationId: id, mcp: '' } : { installationId: '', mcp: slug });
  };

  const active = isCalls ? calls : usage;
  const noUsage = usage.tokens?.totals.calls === 0 && !mcp;

  return (
    <MotionConfig reducedMotion="user">
      <PageHeader title="Monitoramento" description="Chamadas, erros, tempo de resposta e consumo dos seus agentes nos últimos 30 dias."
        search={<SearchField label={isCalls ? 'Buscar ferramenta, conexão ou código' : 'Buscar conector, ferramenta ou conexão'} value={query} onChange={setQuery} shortcut />}>
        <Button variant="outline" disabled={active.busy} aria-busy={active.busy || undefined} onClick={() => void active.reload()}>
          <RefreshCw className={active.busy ? 'animate-spin' : undefined} aria-hidden="true" />Atualizar
        </Button>
      </PageHeader>

      <Tabs value={tab} onValueChange={(value) => { setQuery(''); update({ tab: value as MonitoringTab }); }} className="flex flex-col lg:min-h-0 lg:flex-1">
        <div className="mb-4 flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-[var(--border-field)] lg:border-b">
          <TabsList aria-label="Monitoramento" className="w-full lg:-mb-px lg:w-auto lg:border-b-0">
            <TabsTrigger value="calls">Chamadas</TabsTrigger>
            <TabsTrigger value="usage">Consumo</TabsTrigger>
          </TabsList>
          {isCalls
            ? <CallFiltersBar params={params} installations={installations.data ?? []} grants={grants.data ?? []} />
            : <UsageFiltersBar params={params} mcp={mcp} mcps={usage.tokens?.mcps ?? []} connectors={connectors} onPickConnector={pickConnector} />}
        </div>
        {active.error && <ErrorState className="mb-4 shrink-0" message={active.error} onRetry={() => void active.reload()} />}
        <TabsContent value="calls" fill className={content}>
          {calls.calls
            ? <CallsPanel key={JSON.stringify(filters)} data={calls} calls={calls.calls} filters={filters} query={query} connectors={connectors}
                onClear={() => { setQuery(''); update({ installationId: '', grantId: '', status: '', mcp: '' }); }} onWiden={() => update({ period: '30d' })} />
            : !calls.error && <CallsSkeleton />}
        </TabsContent>
        <TabsContent value="usage" fill className={content}>
          {noUsage && <QuietScene title="Ainda não há consumo" text={`Nenhuma chamada ${PERIODS[period].text}. Depois delas, você vê o que mais gasta e em que dia.`} />}
          {usage.tokens && !noUsage && !usage.loading && (
            <UsagePanel data={usage} tokens={usage.tokens} query={query} periodText={PERIODS[period].text} connectors={connectors} onPickConnector={pickConnector} />
          )}
          {usage.loading && !usage.error && <UsageSkeleton />}
        </TabsContent>
      </Tabs>
    </MotionConfig>
  );
}

export default function MonitoringPage() {
  return <Suspense fallback={<CallsSkeleton />}><Monitoring /></Suspense>;
}
