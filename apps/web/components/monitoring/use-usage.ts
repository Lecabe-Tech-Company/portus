'use client';

import { useCallback, useState } from 'react';
import { useApi } from '@/lib/hooks';
import type { TokenStats, UsageStats } from './types';

export interface UsageFilters {
  days: number;
  /** Conector pelo identificador do registro. Vazio = todos. */
  mcp: string;
  /** O mesmo conector pelo id. Falta quando ele já foi removido ou é do próprio Plugway. */
  installationId?: string;
}

/**
 * Consumo do período. Os tokens são filtrados pelo identificador do conector e o resto pelo id;
 * sem id, `usage` cobriria todos os conectores, então os números que dependem dele ficam de fora.
 */
export function useUsage({ days, mcp, installationId }: UsageFilters, enabled: boolean) {
  const tokenQuery = new URLSearchParams({ days: String(days), ...(mcp && { mcp }) });
  const usageQuery = new URLSearchParams({ days: String(days), ...(installationId && { installationId }) });
  const tokens = useApi<TokenStats>(enabled ? `/stats/tokens?${tokenQuery}` : null);
  const usage = useApi<UsageStats>(enabled ? `/stats/usage?${usageQuery}` : null);
  const [reloading, setReloading] = useState(false);
  const { reload: reloadTokens } = tokens;
  const { reload: reloadUsage } = usage;

  const reload = useCallback(async () => {
    setReloading(true);
    try { await Promise.all([reloadTokens(), reloadUsage()]); } finally { setReloading(false); }
  }, [reloadTokens, reloadUsage]);

  return {
    tokens: tokens.data,
    /** Volume, erros e tempos do mesmo recorte dos tokens; indefinido quando o recorte não existe aqui. */
    usage: mcp && !installationId ? undefined : usage.data,
    installations: usage.data?.installations,
    loading: !tokens.data || !usage.data,
    error: tokens.error ?? usage.error,
    busy: reloading || tokens.loading || usage.loading,
    reload,
  };
}

export type UsageData = ReturnType<typeof useUsage>;
