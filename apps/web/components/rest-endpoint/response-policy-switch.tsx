import { Switch } from '@/components/ui/switch';
import type { RestResponsePolicy } from '@/lib/types';
import { cn } from '@/lib/utils';

/** O que chega ao agente em chamadas com credenciais, em uma frase. */
export const POLICY_TEXT: Record<RestResponsePolicy, string> = {
  redacted_body: 'O agente recebe a resposta completa. Só fica de fora a que repetir uma credencial.',
  metadata_only: 'O agente recebe só o status quando a chamada usa credenciais, sem a resposta.',
};

/** Chave da sanitização: ligada, o corpo da resposta não chega ao agente. */
export function ResponsePolicySwitch({ id, policy, disabled, onChange, className }: {
  id: string;
  policy: RestResponsePolicy;
  disabled?: boolean;
  onChange: (policy: RestResponsePolicy) => void;
  className?: string;
}) {
  return (
    <div className={cn('flex items-start justify-between gap-4', className)}>
      <div className="min-w-0">
        <strong id={id} className="block text-[14px] leading-5 text-[var(--title)]">Sanitizar a resposta</strong>
        <p id={`${id}-text`} className="text-[13px] leading-5 text-[var(--muted)]">{POLICY_TEXT[policy]}</p>
      </div>
      <Switch checked={policy === 'metadata_only'} disabled={disabled} onCheckedChange={(on) => onChange(on ? 'metadata_only' : 'redacted_body')} aria-labelledby={id} aria-describedby={`${id}-text`} />
    </div>
  );
}
