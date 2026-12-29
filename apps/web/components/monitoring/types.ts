import type { Usage } from '@/lib/types';

/** Resposta de GET /stats/usage: além do resumo, as chamadas por conexão. */
export interface UsageStats extends Usage {
  byGrant: { grantId: string | null; grantName: string; calls: number; errors: number; share: number }[];
}

export interface Metrics {
  calls: number;
  errors: number;
  inTokens: number;
  outTokens: number;
  totalTokens: number;
  avgIn: number;
  avgOut: number;
  avgTotal: number;
  p95Out: number;
  maxOut: number;
  avgMs: number;
}

/** Resposta de GET /stats/tokens. */
export interface TokenStats {
  days: number;
  totals: Metrics & { estimatedShare: number };
  discovery: Metrics;
  execution: Metrics;
  byDay: { day: string; calls: number; inTokens: number; outTokens: number }[];
  byMcp: (Metrics & { mcp: string })[];
  byTool: (Metrics & { mcp: string; tool: string; discovery: boolean })[];
  mcps: string[];
}
