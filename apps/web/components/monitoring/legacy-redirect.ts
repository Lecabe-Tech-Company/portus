import { redirect } from 'next/navigation';
import type { MonitoringTab } from './use-monitoring-params';

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Endereços antigos levam à aba certa do Monitoramento, com os filtros que já vinham no link. */
export async function redirectToMonitoring(tab: MonitoringTab, searchParams: SearchParams): Promise<never> {
  const query = new URLSearchParams({ tab });
  for (const [key, value] of Object.entries(await searchParams)) {
    const first = Array.isArray(value) ? value[0] : value;
    if (first && key !== 'tab') query.set(key, first);
  }
  redirect(`/monitoring?${query}`);
}
