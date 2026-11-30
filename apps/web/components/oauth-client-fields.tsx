'use client';

import { useEffect, useState } from 'react';
import { CopyButton } from '@/components/copy-button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';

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
}: {
  value: OAuthClientValue;
  onChange: (v: OAuthClientValue) => void;
  errors: Record<string, string>;
  callbackUrl?: string;
  hasClientSecret?: boolean;
  defaultScopes?: string | null;
  templateClient?: boolean;
}) {
  const cb = useCallbackUrl(callbackUrl);
  return (
    <div className="grid gap-4">
      <div className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)] p-3.5 text-[12.5px] leading-5 text-[var(--text)]">
        <p>
          {templateClient
            ? 'Este MCP já tem um app OAuth configurado pelo Plugway. Preencha abaixo só se quiser usar o seu.'
            : 'Se o provedor aceitar registro automático (CIMD ou DCR), deixe em branco: o Plugway conecta sozinho. Provedores como GitHub, Slack ou Google exigem um app OAuth próprio cadastrado com a URL de callback abaixo.'}
        </p>
        <p className="mt-2 font-medium text-[var(--title)]">URL de callback para cadastrar no provedor</p>
        <div className="mt-1 flex items-center gap-2">
          <code className="code-block min-w-0 flex-1 truncate rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1">{cb}</code>
          <CopyButton value={cb} />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="oauth-client-id" label="Client ID" optional error={errors['oauthClient.clientId']}>
          <Input className="code-block" autoComplete="off" spellCheck={false} value={value.clientId} onChange={(e) => onChange({ ...value, clientId: e.target.value })} />
        </FormField>
        <FormField
          id="oauth-client-secret"
          label="Client secret"
          optional
          hint={hasClientSecret ? 'Secret salvo. Deixe em branco para manter.' : 'Vazio para clients públicos (só PKCE).'}
          error={errors['oauthClient.clientSecret']}
        >
          <Input
            type="password"
            className="code-block"
            autoComplete="off"
            placeholder={hasClientSecret ? '••••••••' : undefined}
            value={value.clientSecret}
            onChange={(e) => onChange({ ...value, clientSecret: e.target.value })}
          />
        </FormField>
      </div>
      <FormField
        id="oauth-scopes"
        label="Escopos"
        optional
        hint={defaultScopes ? `Padrão do catálogo: ${defaultScopes}` : 'Separados por espaço. Vazio usa o padrão do provedor.'}
        error={errors.oauthScopes}
      >
        <Input className="code-block" autoComplete="off" spellCheck={false} placeholder={defaultScopes ?? 'read write'} value={value.scopes} onChange={(e) => onChange({ ...value, scopes: e.target.value })} />
      </FormField>
    </div>
  );
}

export function oauthPayload(v: OAuthClientValue) {
  return {
    oauthClient: v.clientId.trim() ? { clientId: v.clientId.trim(), ...(v.clientSecret ? { clientSecret: v.clientSecret } : {}) } : undefined,
    oauthScopes: v.scopes.trim() || undefined,
  };
}
