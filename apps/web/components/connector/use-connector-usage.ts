'use client';

import { useMemo } from 'react';
import { useApi } from '@/lib/hooks';

export const USAGE_DAYS = 7;

interface UsageStats {
  totals: { calls: number; errors: number; p95Ms: number; totalTokens: number };
  byGrant: { grantId: string | null; calls: number }[];
}

interface TokenStats {
  byTool: { tool: string; discovery: boolean; calls: number; errors: number }[];
}

export interface ToolUsage {
  calls: number;
  errors: number;
}

/** Uso dos últimos 7 dias: totais por conector e, à parte, por ferramenta (só o painel de tokens traz mais de dez). */
export function useConnectorUsage(id: string, slug: string | undefined) {
  const stats = useApi<UsageStats>(`/stats/usage?days=${USAGE_DAYS}&installationId=${id}`);
  const tokens = useApi<TokenStats>(slug ? `/stats/tokens?days=${USAGE_DAYS}&mcp=${encodeURIComponent(slug)}` : null);

  const byTool = useMemo(
    () => tokens.data && new Map<string, ToolUsage>(tokens.data.byTool.filter((row) => !row.discovery).map((row) => [row.tool, row])),
    [tokens.data],
  );
  const callsByGrant = useMemo(() => new Map(stats.data?.byGrant.map((row) => [row.grantId, row.calls])), [stats.data]);

  return {
    totals: stats.data?.totals,
    byTool,
    callsByGrant,
    error: stats.error ?? tokens.error,
    reload: () => Promise.all([stats.reload(), tokens.reload()]),
  };
}

export type ConnectorUsage = ReturnType<typeof useConnectorUsage>;
