import { ChevronRight } from 'lucide-react';
import { FIELD } from '@/components/rest-endpoint/draft';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import type { FieldsProps } from './draft';
import { OAuthExtras } from './oauth-fields';

const MONO = `${FIELD} font-mono`;

/** Como o token viaja e quando renovar. Já vem com o que serve para a maioria das APIs. */
export function AdvancedFields({ draft, patch, errors }: FieldsProps) {
  const oauth = draft.type === 'oauth2_client_credentials' || draft.type === 'oauth2_authorization_code';
  const login = draft.type === 'oauth2_authorization_code';
  const custom = draft.type === 'custom_token';
  return (
    <details className="group" open={errors.headerName ? true : undefined}>
      <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1 rounded-[var(--radius-control)] text-[13px] font-[475] text-[var(--accent-strong)] max-lg:min-h-10">
        <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden="true" /> Ajustes do token
      </summary>
      <div className="mt-3 grid items-start gap-4 sm:grid-cols-2">
        <FormField id="auth-header" label="Cabeçalho que leva o token" error={errors.headerName}><Input className={MONO} value={draft.headerName} onChange={(event) => patch({ headerName: event.target.value })} /></FormField>
        <FormField id="auth-prefix" label="Texto antes do token" hint={<>Vai como <code className="font-mono text-[12px]">{draft.headerName.trim() || 'Authorization'}: {draft.tokenPrefix}…</code></>}><Input className={MONO} value={draft.tokenPrefix} onChange={(event) => patch({ tokenPrefix: event.target.value })} /></FormField>
        {oauth && <OAuthExtras draft={draft} patch={patch} login={login} />}
        {oauth && <FormField id="auth-oauth-token-path" label="Campo do token na resposta" error={errors.tokenPath}><Input className={MONO} value={draft.tokenPath} onChange={(event) => patch({ tokenPath: event.target.value })} /></FormField>}
        {login && <FormField id="auth-refresh-path" label="Campo do token de renovação"><Input className={MONO} value={draft.refreshTokenPath} onChange={(event) => patch({ refreshTokenPath: event.target.value })} /></FormField>}
        {(oauth || custom) && (
          <>
            <FormField id="auth-expires-in" label="Campo da validade, em segundos"><Input className={MONO} value={draft.expiresInPath} onChange={(event) => patch({ expiresInPath: event.target.value })} /></FormField>
            {custom && <FormField id="auth-expires-at" label="Campo da data de vencimento" optional><Input className={MONO} placeholder="expires_at" value={draft.expiresAtPath} onChange={(event) => patch({ expiresAtPath: event.target.value })} /></FormField>}
            <FormField id="auth-ttl" label="Validade se a API não disser" hint="Em segundos."><Input type="number" min={0} className={FIELD} value={draft.fallbackTtlSec} onChange={(event) => patch({ fallbackTtlSec: event.target.value })} /></FormField>
            <FormField id="auth-margin" label="Renovar antes de vencer" hint="Em segundos, até 3600."><Input type="number" min={0} max={3600} className={FIELD} value={draft.refreshMarginSec} onChange={(event) => patch({ refreshMarginSec: event.target.value })} /></FormField>
            <div className="grid gap-2 text-[13px] text-[var(--title)] sm:col-span-2">
              <label className="flex items-center gap-2 max-lg:min-h-10"><Checkbox checked={draft.retryOn401} onCheckedChange={(value) => patch({ retryOn401: value === true })} /> Renovar e tentar mais uma vez quando a API responder 401</label>
              <label className="flex items-center gap-2 max-lg:min-h-10"><Checkbox checked={draft.retryOn403} onCheckedChange={(value) => patch({ retryOn403: value === true })} /> Fazer o mesmo quando responder 403</label>
            </div>
          </>
        )}
      </div>
    </details>
  );
}
