import type { Usage } from '@/lib/types';

interface Volume {
  calls: number;
  errors: number;
  tokens: number;
}

/** Resposta de GET /stats/usage com o que a Visão geral usa. `byHour` só vem em janelas de até dois dias. */
export interface OverviewUsage extends Omit<Usage, 'totals' | 'byDay' | 'topTools'> {
  from: string;
  to: string;
  totals: Usage['totals'] & { totalTokens: number; accountTotalTokens: string };
  byDay: (Volume & { day: string })[];
  byHour?: (Volume & { hour: string })[];
  byGrant: (Volume & { grantId: string | null; grantName: string; share: number })[];
  topTools: (Volume & { mcp: string; tool: string })[];
  heaviestTools: (Volume & { mcp: string; tool: string })[];
}

export type Measure = 'calls' | 'tokens';
export type Period = '1' | '7' | '30' | 'custom';

export interface OverviewFilters {
  period: Period;
  from: string;
  to: string;
  installationId: string;
  grantId: string;
}

const DAY = 86_400_000;
export const isoDaysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString().slice(0, 10);
export const defaultFilters = (): OverviewFilters => ({ period: '7', from: isoDaysAgo(7), to: isoDaysAgo(0), installationId: '', grantId: '' });

const PERIOD_TEXT: Record<Exclude<Period, 'custom'>, string> = { 1: 'nas últimas 24 horas', 7: 'nos últimos 7 dias', 30: 'nos últimos 30 dias' };
const shortDate = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', day: '2-digit', month: '2-digit' });
export const dayLabel = (day: string) => shortDate.format(new Date(day));
export const periodText = ({ period, from, to }: OverviewFilters) => (period === 'custom' ? `de ${dayLabel(from)} a ${dayLabel(to)}` : PERIOD_TEXT[period]);
