import { concernOf } from '@/components/connections/connection-health';
import { isUrgent, type InstalledConnector } from '@/components/connectors/use-connectors';
import type { Grant, Me } from '@/lib/types';

export interface Alert {
  /** Muda quando o problema muda: ocultar um não esconde o próximo do mesmo lugar. */
  id: string;
  kind: 'Conta' | 'Conector' | 'Conexão';
  title: string;
  text: string;
  tone: 'danger' | 'warning';
  action: { label: string; href: string };
}

const CONNECTOR_TITLE = {
  needs_auth: (name: string) => `${name} precisa de autorização`,
  error: (name: string) => `${name} está instável`,
};

/** O que pede uma decisão, do mais grave ao mais leve. O(conectores + conexões). */
export function alertsOf(me: Me, connectors: InstalledConnector[], grants: Grant[]): Alert[] {
  const alerts: Alert[] = [];
  if (me.role === 'admin' && !me.mfaEnabled) {
    alerts.push({
      id: 'mfa', kind: 'Conta', tone: 'warning', title: 'Falta ativar a verificação em duas etapas',
      text: 'Quem administra precisa dela para abrir a Operação.', action: { label: 'Ativar', href: '/settings#mfa' },
    });
  }
  for (const { installation, name, health } of connectors.filter(isUrgent)) {
    alerts.push({
      id: `${installation.id}:${health.status}`, kind: 'Conector', tone: health.tone === 'danger' ? 'danger' : 'warning',
      title: CONNECTOR_TITLE[health.status === 'needs_auth' ? 'needs_auth' : 'error'](name),
      text: health.why ?? '', action: health.action ?? { label: 'Abrir', href: `/installations/${installation.id}` },
    });
  }
  for (const grant of grants) {
    const concern = concernOf(grant);
    if (!concern) continue;
    alerts.push({
      id: `${grant.id}:${concern.short.replace(/\d+/g, '')}`, kind: 'Conexão', tone: concern.tone === 'destructive' ? 'danger' : 'warning',
      title: `${grant.name}: ${concern.short}`, text: concern.long, action: { label: 'Ver conexão', href: `/credentials/${grant.id}` },
    });
  }
  return alerts.sort((a, b) => Number(b.tone === 'danger') - Number(a.tone === 'danger'));
}
