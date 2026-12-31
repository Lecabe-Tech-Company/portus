'use client';

import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { SecretInput } from '@/components/connect/secret-input';
import { CopyButton } from '@/components/copy-button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import type { OAuthProviderGuide } from '@/lib/types';

export type OAuthClientValue = { clientId: string; clientSecret: string; scopes: string };

export function useCallbackUrl(fromApi?: string) {
  const [url, setUrl] = useState(fromApi ?? '');
  useEffect(() => {
    if (!fromApi) setUrl(`${window.location.origin}/api/oauth/upstream/callback`);
  }, [fromApi]);
  return url;
}

/**
 * Client OAuth próprio (opcional). Necessário para provedores sem registro dinâmico (DCR),
 * como GitHub e Google: o usuário cria um app OAuth lá com a URL de callback do Plugway.
 */
export function OAuthClientFields({
  value,
  onChange,
  errors,
  callbackUrl,
  hasClientSecret,
  defaultScopes,
  templateClient,
  required,
  guide,
}: {
  value: OAuthClientValue;
  onChange: (v: OAuthClientValue) => void;
  errors: Record<string, string>;
  callbackUrl?: string;
  hasClientSecret?: boolean;
  defaultScopes?: string | null;
  templateClient?: boolean;
  /** O provedor não aceita registro automático (CIMD/DCR): Client ID passa a ser obrigatório. */
  required?: boolean;
  /** Passo a passo do provedor (Google, GitHub…), quando conhecido. */
  guide?: OAuthProviderGuide | null;
}) {
  const cb = useCallbackUrl(callbackUrl);
  const secretRequired = Boolean(required && guide?.requiresSecret);
  const provider = guide ? `do ${guide.name}` : 'do provedor';
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 text-[13px] leading-5">
      {!required && (
        <p className="text-[var(--muted)]">
          {templateClient ? 'O Plugway já tem um app OAuth para este conector. Preencha só se quiser usar o seu.' : 'Muitos provedores cadastram o Plugway sozinhos. Preencha só se o seu exigir um app.'}
        </p>
      )}
      <ol className="list-decimal space-y-1 pl-5 text-[var(--text)]">
        {(guide?.steps ?? DEFAULT_STEPS).map((step) => <li key={step}>{step}</li>)}
      </ol>
      {guide && (
        <a href={guide.consoleUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-6 items-center gap-1 justify-self-start font-[475] text-[var(--accent-strong)] underline-offset-4 hover:underline max-lg:min-h-10">
          Abrir o painel {provider} <ExternalLink className="size-3.5" aria-hidden="true" />
        </a>
      )}
      <div className="grid gap-1">
        <span className="font-medium text-[var(--muted)]">URL de retorno</span>
        <div className="flex items-center gap-2 rounded-[var(--radius-control)] bg-[var(--background)] p-1 pl-3">
          <code className="code-block min-w-0 flex-1 select-all [overflow-wrap:anywhere] text-[var(--title)]">{cb}</code>
          <CopyButton value={cb} className="h-8 max-lg:h-10" />
        </div>
      </div>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <FormField id="oauth-client-id" label="Client ID" required={required} optional={!required} error={errors['oauthClient.clientId']}>
          <Input className="code-block h-10" autoComplete="off" spellCheck={false} value={value.clientId} onChange={(e) => onChange({ ...value, clientId: e.target.value })} />
        </FormField>
        <FormField
          id="oauth-client-secret"
          label="Client Secret"
          required={secretRequired && !hasClientSecret}
          optional={!(secretRequired && !hasClientSecret)}
          hint={hasClientSecret ? 'Salvo. Deixe em branco para manter.' : secretRequired ? undefined : 'Só se o provedor pedir.'}
          error={errors['oauthClient.clientSecret']}
        >
          <SecretInput className="h-10" placeholder={hasClientSecret ? '••••••••' : undefined} value={value.clientSecret} onChange={(e) => onChange({ ...value, clientSecret: e.target.value })} />
        </FormField>
      </div>
      <ScopesField value={value.scopes} onChange={(scopes) => onChange({ ...value, scopes })} defaultScopes={defaultScopes} error={errors.oauthScopes} />
    </div>
  );
}

const DEFAULT_STEPS = ['No painel do provedor, crie um app OAuth e cadastre a URL de retorno abaixo.', 'Copie o Client ID e, se o provedor pedir, o Client Secret.'];

/** Permissões pedidas ao provedor. Vazio usa o padrão. */
export function ScopesField({ value, onChange, defaultScopes, error }: { value: string; onChange: (scopes: string) => void; defaultScopes?: string | null; error?: string }) {
  return (
    <FormField id="oauth-scopes" label="Escopos" optional hint={defaultScopes ? <>Vazio usa os do catálogo: <span className="font-mono [overflow-wrap:anywhere]">{defaultScopes}</span></> : 'Separe por espaço. Vazio usa o padrão do provedor.'} error={error}>
      <Input className="code-block h-10" autoComplete="off" spellCheck={false} placeholder="read write" value={value} onChange={(e) => onChange(e.target.value)} />
    </FormField>
  );
}

/** Validação local quando o provedor exige app OAuth próprio. Retorna erros por campo (vazio = ok). */
export function validateRequiredOAuthClient(
  v: OAuthClientValue,
  opts: { required?: boolean; guide?: OAuthProviderGuide | null; hasClientSecret?: boolean },
): Record<string, string> {
  if (!opts.required) return {};
  const errors: Record<string, string> = {};
  if (!v.clientId.trim()) errors['oauthClient.clientId'] = 'Informe o Client ID do seu app OAuth';
  if (opts.guide?.requiresSecret && !v.clientSecret && !opts.hasClientSecret) {
    errors['oauthClient.clientSecret'] = `Informe o Client Secret do app OAuth do ${opts.guide.name}`;
  }
  return errors;
}

export function oauthPayload(v: OAuthClientValue) {
  return {
    oauthClient: v.clientId.trim() ? { clientId: v.clientId.trim(), ...(v.clientSecret ? { clientSecret: v.clientSecret } : {}) } : undefined,
    oauthScopes: v.scopes.trim() || undefined,
  };
}
