'use client';

import { useEffect, useState } from 'react';
import { ExternalLink, ShieldAlert } from 'lucide-react';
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
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      {required ? (
        <div className="rounded-[var(--radius-control)] border border-[var(--warning-border)] bg-[var(--warning-soft)] p-3.5 text-[12.5px] leading-5 text-[var(--text)]">
          <p className="flex items-start gap-2 font-semibold text-[var(--title)]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--warning)]" aria-hidden="true" />
            {guide ? `O ${guide.name} exige um app OAuth próprio` : 'Este provedor exige um app OAuth próprio'}
          </p>
          <p className="mt-1">
            Ele não aceita registro automático de cliente (CIMD/DCR). Cadastre um app OAuth no provedor com a URL de callback abaixo e
            informe o Client ID{guide?.requiresSecret ? ' e o Client Secret' : ' (e o Secret, se houver)'} para conectar.
          </p>
          {guide && (
            <>
              <ol className="mt-2 list-decimal space-y-1 pl-4">
                {guide.steps.map((step, idx) => (
                  <li key={idx}>{step}</li>
                ))}
              </ol>
              <a
                href={guide.consoleUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center gap-1 font-medium text-[var(--accent-strong)] hover:underline"
              >
                Abrir console do {guide.name} <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </>
          )}
          <p className="mt-2 font-medium text-[var(--title)]">URL de callback para cadastrar no provedor</p>
          <div className="mt-1 flex items-center gap-2">
            <code className="code-block min-w-0 flex-1 truncate rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 py-1">{cb}</code>
            <CopyButton value={cb} />
          </div>
        </div>
      ) : (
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
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="oauth-client-id" label="Client ID" required={required} optional={!required} error={errors['oauthClient.clientId']}>
          <Input className="code-block" autoComplete="off" spellCheck={false} value={value.clientId} onChange={(e) => onChange({ ...value, clientId: e.target.value })} />
        </FormField>
        <FormField
          id="oauth-client-secret"
          label="Client secret"
          required={secretRequired && !hasClientSecret}
          optional={!(secretRequired && !hasClientSecret)}
          hint={
            hasClientSecret
              ? 'Secret salvo. Deixe em branco para manter.'
              : secretRequired
                ? `Obrigatório para apps OAuth do ${guide?.name}.`
                : 'Vazio para clients públicos (só PKCE).'
          }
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
