import type { InstallationStatus, InstallationSummary } from '@/lib/types';
import { diagnoseConnector, type ConnectorFix } from './diagnosis';
import { formatInteger } from './format';

export interface ConnectorCalls {
  calls: number;
  errors: number;
}

export interface ConnectorHealth {
  status: InstallationStatus;
  tone: 'positive' | 'danger' | 'warning' | 'neutral';
  /** Por que precisa de atenção. Falta quando está tudo certo. */
  why?: string;
  action?: { label: string; href: string };
}

/** Abaixo de 95% de sucesso o conector pede atenção, mesmo conectado. Poucas chamadas não dizem nada. */
const FAILING_SHARE = 0.05;
const MIN_CALLS = 20;

const FIX_HREF: Record<ConnectorFix, (id: string) => string> = {
  authorize: (id) => `/installations/new?installation=${id}`,
  reconnect: (id) => `/installations/new?installation=${id}`,
  settings: (id) => `/installations/${id}`,
  errors: (id) => `/monitoring?installationId=${id}&status=problem&period=7d`,
  enable: (id) => `/installations/${id}`,
};

const failuresText = ({ calls, errors }: ConnectorCalls) =>
  `${formatInteger(errors)} de ${formatInteger(calls)} chamadas falharam nos últimos 7 dias.`;

/** Estado de um conector na lista: o que o servidor informa e o que as chamadas da semana mostram. */
export function connectorHealth(inst: InstallationSummary, usage: ConnectorCalls = { calls: 0, errors: 0 }): ConnectorHealth {
  const failing = usage.calls >= MIN_CALLS && usage.errors / usage.calls > FAILING_SHARE;
  const diagnosis = diagnoseConnector(inst);
  if (diagnosis) {
    const { fix, text, tone } = diagnosis;
    return {
      status: inst.status,
      tone,
      why: tone !== 'neutral' && usage.errors ? `${text} ${failuresText(usage)}` : text,
      action: fix && { label: fix.label, href: FIX_HREF[fix.kind](inst.id) },
    };
  }
  if (failing) return { status: 'error', tone: 'warning', why: failuresText(usage), action: { label: 'Ver erros', href: FIX_HREF.errors(inst.id) } };
  return { status: inst.status, tone: 'positive' };
}

const URGENCY: Record<ConnectorHealth['tone'], number> = { danger: 0, warning: 1, positive: 2, neutral: 3 };
export const byUrgency = (a: ConnectorHealth, b: ConnectorHealth) => URGENCY[a.tone] - URGENCY[b.tone];
export const needsAttention = ({ tone }: ConnectorHealth) => tone === 'danger' || tone === 'warning';
