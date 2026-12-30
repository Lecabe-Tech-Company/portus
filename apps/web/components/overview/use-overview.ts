'use client';

import { useCallback, useMemo, useState } from 'react';
import { useApi } from '@/lib/hooks';
import type { OverviewFilters, OverviewUsage } from './types';

const DAY = 86_400_000;
const POLL_MS = 60_000;
/** O histórico guarda 30 dias: só dá para comparar janelas que cabem duas vezes nele. */
const COMPARABLE: Partial<Record<OverviewFilters['period'], number>> = { 1: 1, 7: 7 };

function pathOf({ period, from, to, installationId, grantId }: OverviewFilters) {
  const query = new URLSearchParams(period === 'custom' ? { from, to } : { days: period });
  if (installationId) query.set('installationId', installationId);
  if (grantId) query.set('grantId', grantId);
  return `/stats/usage?${query}`;
}

function previousPathOf({ period, installationId, grantId }: OverviewFilters) {
  const days = COMPARABLE[period];
  if (!days) return null;
  const end = Date.now() - days * DAY;
  const query = new URLSearchParams({ from: new Date(end - days * DAY).toISOString(), to: new Date(end).toISOString() });
  if (installationId) query.set('installationId', installationId);
  if (grantId) query.set('grantId', grantId);
  return `/stats/usage?${query}`;
}

/** Uso do período e o do período anterior de mesmo tamanho. */
export function useOverview(filters: OverviewFilters) {
  const path = useMemo(() => pathOf(filters), [filters]);
  // O instante entra no endereço: recalcular a cada desenho pediria a mesma coisa sem parar.
  const previousPath = useMemo(() => previousPathOf(filters), [filters]);
  const usage = useApi<OverviewUsage>(path, { pollMs: POLL_MS });
  const previous = useApi<OverviewUsage>(previousPath);
  const [refreshing, setRefreshing] = useState(false);
  const { reload: reloadUsage } = usage;
  const { reload: reloadPrevious } = previous;

  const refresh = useCallback(async (...others: (() => Promise<unknown>)[]) => {
    setRefreshing(true);
    try { await Promise.all([reloadUsage(), reloadPrevious(), ...others.map((reload) => reload())]); } finally { setRefreshing(false); }
  }, [reloadUsage, reloadPrevious]);

  return { usage: usage.data, previous: previous.data, error: usage.error, busy: refreshing || usage.loading, refresh };
}
