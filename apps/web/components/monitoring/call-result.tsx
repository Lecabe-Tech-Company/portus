import { Ban, Check, CircleX, Timer, Unplug, type LucideIcon } from 'lucide-react';
import type { CallLog, CallStatus, InstallationStatus } from '@/lib/types';
import { cn } from '@/lib/utils';

export const CALL_RESULTS: Record<CallStatus, { label: string; icon: LucideIcon }> = {
  ok: { label: 'Sucesso', icon: Check },
  tool_error: { label: 'Erro da ferramenta', icon: CircleX },
  upstream_error: { label: 'Falha no conector', icon: Unplug },
  timeout: { label: 'Tempo esgotado', icon: Timer },
  denied: { label: 'Sem permissão', icon: Ban },
};

export const PROBLEM_STATUSES = (Object.keys(CALL_RESULTS) as CallStatus[]).filter((status) => status !== 'ok');

export function CallResult({ status, iconOnly }: { status: CallStatus; iconOnly?: boolean }) {
  const { label, icon: Icon } = CALL_RESULTS[status];
  return (
    <span title={iconOnly ? label : undefined} className={cn('flex items-center gap-1 text-[13px] font-[475]', status === 'ok' ? 'text-[var(--positive)]' : 'text-[var(--danger)]')}>
      <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <span className={iconOnly ? 'sr-only' : undefined}>{label}</span>
    </span>
  );
}

export interface Diagnosis {
  reason: string;
  fix?: { href: string; label: string };
}

/** Cada falha diz o que aconteceu e onde resolver. */
export function diagnose(call: CallLog, connectorStatus?: InstallationStatus): Diagnosis | null {
  const connector = call.installationId ? { href: `/installations/${call.installationId}`, label: 'Abrir conector' } : undefined;
  switch (call.status) {
    case 'ok':
      return null;
    case 'denied':
      return {
        reason: 'A conexão usada não tem acesso a esta ferramenta, ou foi revogada, ou venceu.',
        fix: { href: call.grantId ? `/credentials/${call.grantId}` : '/credentials', label: 'Liberar na conexão' },
      };
    case 'upstream_error':
      return {
        reason: connectorStatus === 'needs_auth'
          ? 'A autorização deste conector venceu. Enquanto ela não for refeita, toda chamada falha.'
          : 'O conector não respondeu ou recusou o pedido. Costuma ser autorização vencida ou servidor fora do ar.',
        fix: connector,
      };
    case 'timeout':
      return { reason: 'A ferramenta passou do tempo limite e o Plugway parou de esperar. Tente de novo; se repetir, confira o conector e o tamanho da consulta.', fix: connector };
    case 'tool_error':
      return {
        reason: 'O conector recebeu o pedido e respondeu com erro. Quase sempre é um dado que o agente enviou errado ou falta de permissão no sistema de destino.',
        fix: connector && { ...connector, label: 'Ver a ferramenta' },
      };
  }
}
