export const APP_NAME = 'Plugway';

export const RUNNER_SANDBOX_UNAVAILABLE = {
  code: 'RUNNER_SANDBOX_UNAVAILABLE',
  message: 'A execução de conectores de pacote está indisponível porque o isolamento não está ativo. Avise o administrador.',
} as const;

export class RunnerSandboxUnavailableError extends Error {
  constructor() {
    super(RUNNER_SANDBOX_UNAVAILABLE.message);
  }
}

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
