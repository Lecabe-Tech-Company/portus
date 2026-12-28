export const APP_NAME = 'Plugway';

export type HealthStatus = 'ok' | 'degraded' | 'down';

export interface HealthReport {
  service: string;
  status: HealthStatus;
  checks?: Record<string, { ok: boolean; error?: string }>;
}

export function healthReport(
  service: string,
  checks?: HealthReport['checks'],
): HealthReport {
  const ok = !checks || Object.values(checks).every((c) => c.ok);
  return { service, status: ok ? 'ok' : 'degraded', checks };
}

export * from './company';
