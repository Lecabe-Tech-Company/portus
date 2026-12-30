'use client';

import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import type { CallStatus } from '@/lib/types';
import { CALL_RESULTS } from './call-result';
import type { StatusFilter } from './use-calls';
import { isPeriod, type Period } from './periods';

export type MonitoringTab = 'calls' | 'usage';

const isStatus = (value: string): value is CallStatus | 'problem' => value === 'problem' || value in CALL_RESULTS;

/** Aba, período e filtros moram no endereço: outras telas apontam para cá já filtrado, e o link pode ser guardado. */
export function useMonitoringParams() {
  const params = useSearchParams();
  const values = useMemo(() => {
    const tab: MonitoringTab = params.get('tab') === 'usage' ? 'usage' : 'calls';
    const status = params.get('status') ?? '';
    const asked = params.get('period');
    // O consumo é somado por dia no servidor: a menor janela dele é de 24 horas.
    const fallback: Period = tab === 'usage' ? '7d' : '24h';
    const period = !isPeriod(asked) ? fallback : tab === 'usage' && asked === '1h' ? '24h' : asked;
    return {
      tab,
      period,
      installationId: params.get('installationId') ?? '',
      grantId: params.get('grantId') ?? '',
      status: (isStatus(status) ? status : '') as StatusFilter,
      /** Conector que já não existe ou é do próprio Plugway: só o consumo filtra por ele. */
      mcp: params.get('mcp') ?? '',
    };
  }, [params]);

  const update = useCallback((patch: Partial<typeof values>) => {
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(patch)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    window.history.replaceState(null, '', url);
  }, []);

  return { ...values, update };
}
