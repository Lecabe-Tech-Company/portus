import { Badge, StatusBadge, type StatusTone } from '@/components/ui/badge';
import type { CallStatus, HttpMethod, InstallationStatus, Transport } from '@/lib/types';

const installation: Record<InstallationStatus, { tone: StatusTone; label: string }> = {
  ok: { tone: 'positive', label: 'Conectado' },
  pending: { tone: 'neutral', label: 'Conectando' },
  error: { tone: 'warning', label: 'Instável' },
  needs_auth: { tone: 'destructive', label: 'Requer autenticação' },
  disabled: { tone: 'neutral', label: 'Desativado' },
};

export const INSTALLATION_STATUS_LABEL = Object.fromEntries(
  Object.entries(installation).map(([k, v]) => [k, v.label]),
) as Record<InstallationStatus, string>;

/** `compact` deixa só o ícone, para quando estar tudo bem é o esperado; o rótulo continua para leitor de tela. */
export function InstallationStatusBadge({ status, compact, className }: { status: InstallationStatus; compact?: boolean; className?: string }) {
  const s = installation[status];
  return <StatusBadge tone={s.tone} label={s.label} compact={compact} className={className} />;
}

const call: Record<CallStatus, { tone: StatusTone; label: string }> = {
  ok: { tone: 'positive', label: 'OK' },
  tool_error: { tone: 'warning', label: 'Erro da ferramenta' },
  timeout: { tone: 'destructive', label: 'Timeout' },
  denied: { tone: 'neutral', label: 'Negado' },
  upstream_error: { tone: 'destructive', label: 'Falha no conector' },
};

export function CallStatusBadge({ status }: { status: CallStatus }) {
  const s = call[status];
  return <StatusBadge tone={s.tone} label={s.label} />;
}

const HTTP_METHOD_TONE: Record<HttpMethod, StatusTone> = {
  GET: 'positive',
  POST: 'info',
  PUT: 'warning',
  PATCH: 'warning',
  DELETE: 'destructive',
};

export function HttpMethodBadge({ method }: { method: HttpMethod }) {
  return (
    <Badge variant={HTTP_METHOD_TONE[method]} className="font-mono text-[10.5px] font-semibold tracking-wide">
      {method}
    </Badge>
  );
}

export const TRANSPORT_LABEL: Record<Transport, string> = {
  stdio: 'Pacote (stdio)',
  http: 'HTTP',
  sse: 'SSE',
  builtin: 'Nativo Plugway',
};
