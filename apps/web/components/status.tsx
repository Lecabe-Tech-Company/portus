import { StatusBadge, type StatusTone } from '@/components/ui/badge';
import type { CallStatus, InstallationStatus } from '@/lib/types';

const installation: Record<InstallationStatus, { tone: StatusTone; label: string }> = {
  ok: { tone: 'positive', label: 'Saudável' },
  pending: { tone: 'neutral', label: 'Conectando' },
  error: { tone: 'destructive', label: 'Com erro' },
  needs_auth: { tone: 'warning', label: 'Autorizar' },
  disabled: { tone: 'neutral', label: 'Desativado' },
};

export const INSTALLATION_STATUS_LABEL = Object.fromEntries(
  Object.entries(installation).map(([k, v]) => [k, v.label]),
) as Record<InstallationStatus, string>;

export function InstallationStatusBadge({ status }: { status: InstallationStatus }) {
  const s = installation[status];
  return <StatusBadge tone={s.tone} label={s.label} />;
}

const call: Record<CallStatus, { tone: StatusTone; label: string }> = {
  ok: { tone: 'positive', label: 'OK' },
  tool_error: { tone: 'warning', label: 'Erro da tool' },
  timeout: { tone: 'destructive', label: 'Timeout' },
  denied: { tone: 'neutral', label: 'Negado' },
  upstream_error: { tone: 'destructive', label: 'Falha no MCP' },
};

export function CallStatusBadge({ status }: { status: CallStatus }) {
  const s = call[status];
  return <StatusBadge tone={s.tone} label={s.label} />;
}

export const TRANSPORT_LABEL = { stdio: 'Pacote (stdio)', http: 'HTTP', sse: 'SSE' } as const;
