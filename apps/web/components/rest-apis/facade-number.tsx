import { cn } from '@/lib/utils';
import { plural, type ApiInstance } from './model';
import type { UsageMap } from './use-rest-apis';

export const instanceCalls = (instance: ApiInstance, usage: UsageMap) =>
  instance.endpoints.reduce((sum, endpoint) => sum + (usage.get(endpoint.slug)?.calls ?? 0), 0);

/** O número da fachada: chamadas da semana ou, sem nenhuma, quantos endpoints os agentes já podem usar. */
export function FacadeNumber({ instance, usage, className }: { instance: ApiInstance; usage: UsageMap; className?: string }) {
  const calls = instanceCalls(instance, usage);
  const active = instance.endpoints.filter((endpoint) => endpoint.enabled).length;
  return (
    <span className="flex max-w-full flex-wrap items-baseline gap-x-2">
      <strong className={cn('display tabular', className)}>{(calls || active).toLocaleString('pt-BR')}</strong>
      <span className="text-[13px] leading-5 text-[var(--text)]">
        {calls ? `${calls === 1 ? 'chamada' : 'chamadas'} em 7 dias` : `de ${plural(instance.endpoints.length, 'endpoint ativo', 'endpoints ativos')}`}
      </span>
    </span>
  );
}
