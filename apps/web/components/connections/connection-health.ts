import type { StatusTone } from '@/components/ui/badge';
import { plural } from '@/lib/grant-access';
import type { Grant } from '@/lib/types';

const DAY = 86_400_000;
const SOON_DAYS = 30;
const IDLE_DAYS = 30;

export interface Concern { short: string; long: string; tone: StatusTone }

const daysUntil = (date: string) => Math.ceil((new Date(date).getTime() - Date.now()) / DAY);

/** O que pede uma decisão nesta conexão. Revogada não entra: ela já não acessa nada. */
export function concernOf(grant: Grant): Concern | null {
  if (grant.revokedAt) return null;
  if (grant.expiresAt) {
    const left = daysUntil(grant.expiresAt);
    if (left <= 0) return { short: 'vencida', long: 'O prazo acabou, e o agente não entra mais. Edite a validade para voltar a funcionar.', tone: 'destructive' };
    if (left <= SOON_DAYS) {
      const time = `expira em ${plural(left, 'dia', 'dias')}`;
      return { short: time, long: `${time[0].toUpperCase()}${time.slice(1)}. Edite a validade para não parar de funcionar.`, tone: 'warning' };
    }
  }
  if (!grant.installations.length && !grant.skillIds.length && !grant.allowAdminTools) {
    return { short: 'sem acesso', long: 'Não usa nenhum conector nem Skill. Libere pelo menos um.', tone: 'warning' };
  }
  const idle = -daysUntil(grant.lastUsedAt ?? grant.createdAt);
  if (idle > IDLE_DAYS) {
    return grant.lastUsedAt
      ? { short: `parada há ${idle} dias`, long: `Parada há ${idle} dias. Se ninguém usa, vale revogar.`, tone: 'warning' }
      : { short: 'nunca usada', long: 'Criada há mais de 30 dias e nunca usada. Se não precisa mais, vale revogar.', tone: 'warning' };
  }
  return null;
}

/** Conectores liberados que hoje não respondem ao agente. */
export const brokenConnectors = (grant: Grant) => (grant.revokedAt ? [] : grant.installations.filter((i) => i.status === 'error' || i.status === 'needs_auth'));

export type ConnectionTab = 'active' | 'attention' | 'revoked';

export function inTab(grant: Grant, tab: ConnectionTab) {
  if (tab === 'revoked') return Boolean(grant.revokedAt);
  if (grant.revokedAt) return false;
  return tab === 'active' || Boolean(concernOf(grant)) || brokenConnectors(grant).length > 0;
}

export const kindLabel = (grant: Grant) => {
  if (grant.type === 'token') return 'Token manual';
  return grant.clientName && grant.clientName !== grant.name ? `Login no navegador, ${grant.clientName}` : 'Login no navegador';
};
