import { ExternalLink, RefreshCw, Unplug } from 'lucide-react';
import { StatusBadge, type StatusTone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { RestServiceAuthSummary } from '@/lib/types';

export type AuthBusy = 'save' | 'refresh' | 'connect' | 'disconnect' | null;

const STATUS: Record<RestServiceAuthSummary['status'], { tone: StatusTone; label: string }> = {
  active: { tone: 'positive', label: 'Token guardado e valendo' },
  expired: { tone: 'warning', label: 'Token vencido' },
  needs_auth: { tone: 'warning', label: 'Falta entrar na conta do provedor' },
  error: { tone: 'destructive', label: 'A última renovação falhou' },
  idle: { tone: 'neutral', label: 'Configurado, ainda sem token' },
};

function expiryText({ expiresAt, hasToken, status }: RestServiceAuthSummary) {
  if (!hasToken && status !== 'active') return 'O primeiro token vem no teste ou na próxima chamada.';
  if (!expiresAt) return 'O Plugway renova quando a API pedir.';
  const when = new Date(expiresAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
  return status === 'expired' || Date.parse(expiresAt) <= Date.now() ? `Venceu em ${when}. A próxima chamada renova.` : `Vale até ${when}.`;
}

/** O que já está salvo no servidor e o que dá para fazer com o token agora. */
export function TokenStatus({ auth, busy, onRefresh, onConnect, onDisconnect }: { auth: RestServiceAuthSummary; busy: AuthBusy; onRefresh: () => void; onConnect: () => void; onDisconnect: () => void }) {
  const fixed = auth.type === 'bearer_token';
  const login = auth.type === 'oauth2_authorization_code';
  const status = fixed ? { tone: 'positive' as const, label: 'Token fixo salvo' } : STATUS[auth.status];
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[var(--radius-card)] bg-[var(--tile)] p-4">
      <div className="min-w-0 flex-1 basis-60 text-[13px] leading-5" aria-live="polite">
        <StatusBadge tone={status.tone} label={status.label} className="whitespace-normal" />
        <p>{fixed ? `Vai no cabeçalho ${auth.headerName} de cada chamada.` : expiryText(auth)}</p>
        {auth.lastError && <p className="text-[var(--danger)] [overflow-wrap:anywhere]">{auth.lastError}</p>}
      </div>
      {!fixed && (
        <div className="flex flex-wrap gap-2">
          {login && <Button type="button" variant="outline" className="max-lg:h-10" loading={busy === 'connect'} disabled={Boolean(busy)} onClick={onConnect}><ExternalLink aria-hidden="true" /> {auth.hasToken ? 'Entrar de novo' : 'Entrar na conta'}</Button>}
          {(!login || auth.hasRefreshToken) && <Button type="button" variant="outline" className="max-lg:h-10" loading={busy === 'refresh'} disabled={Boolean(busy)} onClick={onRefresh}><RefreshCw aria-hidden="true" /> Testar agora</Button>}
          {auth.hasToken && <Button type="button" variant="ghost" className="max-lg:h-10" loading={busy === 'disconnect'} disabled={Boolean(busy)} onClick={onDisconnect}><Unplug aria-hidden="true" /> Apagar token</Button>}
        </div>
      )}
    </div>
  );
}
