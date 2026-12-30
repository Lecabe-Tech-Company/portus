import { CopyButton } from '@/components/copy-button';
import { FIELD, SELECT } from '@/components/rest-endpoint/draft';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { Textarea } from '@/components/ui/textarea';
import type { FieldsProps } from './draft';

const MONO = `${FIELD} font-mono`;
export const KEEP_SECRET = 'Já está salvo. Deixe vazio para manter.';

export function BearerFields({ draft, patch, errors }: FieldsProps) {
  return (
    <FormField id="auth-token" label="Token" required={!draft.saved.token} error={errors.token} hint={draft.saved.token ? KEEP_SECRET : 'Cole só o token. O texto que vem antes, como Bearer, entra sozinho.'}>
      <Input type="password" autoComplete="new-password" className={MONO} value={draft.token} onChange={(event) => patch({ token: event.target.value })} />
    </FormField>
  );
}

/** Campos dos dois jeitos de OAuth. `login` pede também o endereço onde a pessoa entra. */
export function OAuthFields({ draft, patch, errors, login, callbackUrl }: FieldsProps & { login: boolean; callbackUrl?: string }) {
  return (
    <>
      {login && callbackUrl && (
        <div className="rounded-[var(--radius-card)] bg-[var(--tile)] p-4 text-[13px] leading-5">
          <p>Cadastre este endereço de retorno no aplicativo do provedor:</p>
          <div className="mt-2 flex items-start gap-2"><code className="min-w-0 flex-1 font-mono text-[12px] leading-5 text-[var(--title)] [overflow-wrap:anywhere]">{callbackUrl}</code><CopyButton value={callbackUrl} label="Copiar endereço de retorno" className="[&>span]:sr-only" /></div>
        </div>
      )}
      <div className="grid items-start gap-4 sm:grid-cols-2">
        {login && <FormField id="auth-authorization-url" label="Endereço de login" required error={errors.authorizationUrl}><Input type="url" className={MONO} placeholder="https://conta.provedor.com/authorize" value={draft.authorizationUrl} onChange={(event) => patch({ authorizationUrl: event.target.value })} /></FormField>}
        <FormField id="auth-token-url" label="Endereço do token" required error={errors.tokenUrl} className={login ? undefined : 'sm:col-span-2'}><Input type="url" className={MONO} placeholder="https://conta.provedor.com/token" value={draft.tokenUrl} onChange={(event) => patch({ tokenUrl: event.target.value })} /></FormField>
        <FormField id="auth-client-id" label="Client ID" required error={errors.clientId}><Input className={MONO} autoComplete="off" value={draft.clientId} onChange={(event) => patch({ clientId: event.target.value })} /></FormField>
        <FormField id="auth-client-secret" label="Client secret" optional={login} error={errors.clientSecret} hint={draft.saved.clientSecret ? KEEP_SECRET : undefined}><Input type="password" autoComplete="new-password" className={MONO} value={draft.clientSecret} onChange={(event) => patch({ clientSecret: event.target.value })} /></FormField>
        <FormField id="auth-scope" label="Permissões" optional hint="O provedor chama de scopes. Separe por espaço." className="sm:col-span-2"><Input className={MONO} placeholder="read write" value={draft.scope} onChange={(event) => patch({ scope: event.target.value })} /></FormField>
      </div>
    </>
  );
}

/** O que só alguns provedores pedem. */
export function OAuthExtras({ draft, patch, login }: Pick<FieldsProps, 'draft' | 'patch'> & { login: boolean }) {
  return (
    <>
      <FormField id="auth-client-method" label="Como enviar as credenciais">
        {(control) => (
          <SearchSelect {...control} className={SELECT} value={draft.clientAuthMethod} onValueChange={(value) => patch({ clientAuthMethod: value as 'body' | 'basic' })}>
            <option value="body">No corpo da chamada</option>
            <option value="basic">No cabeçalho (Basic)</option>
          </SearchSelect>
        )}
      </FormField>
      {login
        ? <label className="flex min-h-8 items-center gap-2 self-end text-[13px] text-[var(--title)] max-lg:min-h-10"><Checkbox checked={draft.usePkce} onCheckedChange={(value) => patch({ usePkce: value === true })} /> Usar PKCE, mais seguro</label>
        : <FormField id="auth-audience" label="Audience" optional><Input className={MONO} placeholder="https://api.empresa.com" value={draft.audience} onChange={(event) => patch({ audience: event.target.value })} /></FormField>}
      <FormField id="auth-extra" label="Parâmetros a mais" optional hint={login ? 'Um por linha, como access_type=offline para o Google.' : 'Um por linha, como resource=https://api.empresa.com.'} className="sm:col-span-2">
        <Textarea rows={2} spellCheck={false} className="code-block" value={draft.extraParams} onChange={(event) => patch({ extraParams: event.target.value })} />
      </FormField>
    </>
  );
}
