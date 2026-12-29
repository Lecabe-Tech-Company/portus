'use client';

import { useEffect } from 'react';
import { Check, CircleAlert, Lock } from 'lucide-react';
import { ConfigFields, HeaderFields } from '@/components/config-fields';
import { EndpointScope } from '@/components/connector/endpoint-scope';
import { OAuthClientFields, ScopesField } from '@/components/oauth-client-fields';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { targetName, targetTemplate, type ConnectMethod, type ConnectTarget } from './connect-model';
import { ConnectOptions } from './connect-options';
import { SecretInput } from './secret-input';
import type { ConnectState } from './use-connect';

interface Copy {
  title: string;
  text: string;
  submit: string;
  safe: string;
}

function copyFor(method: ConnectMethod, name: string, byUrl: boolean, saved: boolean, again: boolean): Copy {
  const provider = byUrl ? 'o provedor' : name;
  switch (method) {
    case 'oauth':
      return { title: byUrl ? 'Entrar no provedor' : `Entrar em ${name}`, text: 'O login abre no site do provedor. O Plugway nunca vê a sua senha.', submit: `Entrar com ${provider}`, safe: 'O acesso fica cifrado e pode ser desligado a qualquer hora.' };
    case 'app':
      return saved
        ? { title: `Entrar de novo em ${name}`, text: 'O app já está cadastrado. Só falta entrar na sua conta outra vez.', submit: `Entrar com ${provider}`, safe: 'O Client Secret fica cifrado e não aparece de novo.' }
        : { title: 'Usar o seu app OAuth', text: 'O Plugway entra no provedor com um app que você cadastra lá.', submit: `Salvar e entrar com ${provider}`, safe: 'O Client Secret fica cifrado e não aparece de novo.' };
    case 'bearer':
      return { title: saved ? 'Testar o token de novo' : again ? 'Trocar o token' : 'Colar o token', text: saved ? 'Se o servidor ainda aceitar o token, nada precisa mudar.' : `Gere um token ${byUrl ? 'no provedor' : `no painel de ${name}`} e cole aqui.`, submit: saved ? 'Testar o token atual' : 'Testar e conectar', safe: 'O token fica cifrado e não aparece de novo.' };
    case 'key':
      return { title: saved ? 'Testar a chave de novo' : again ? 'Trocar a chave' : 'Informar a chave', text: 'O Plugway manda estes headers em toda chamada ao servidor.', submit: saved ? 'Testar a chave atual' : 'Testar e conectar', safe: 'A chave fica cifrada e não aparece de novo.' };
    case 'fields':
      return { title: saved ? 'Testar os dados de novo' : 'Preencher os dados', text: saved ? 'Se nada mudou no serviço, basta testar.' : `É o que ${name} pede para funcionar.`, submit: saved ? 'Testar os dados atuais' : 'Testar e conectar', safe: 'Os segredos ficam cifrados e não aparecem de novo.' };
    case 'endpoints':
      return { title: 'Escolher os endpoints', text: 'Os agentes só alcançam o que estiver liberado aqui.', submit: again ? 'Salvar endpoints' : 'Conectar', safe: 'Você muda esta escolha quando quiser.' };
    case 'none':
      return { title: 'Conectar direto', text: 'Sem login nem token. O Plugway só testa se o conector responde.', submit: 'Testar e conectar', safe: byUrl ? 'Use só com servidores em que você confia.' : 'Nenhum dado seu é pedido.' };
  }
}

/** Passo da direita: o que a forma escolhida pede e o botão que conecta. */
export function ConnectForm({ target, connect }: { target: ConnectTarget; connect: ConnectState }) {
  const { values, edit, method, errors, registration, savedText, change, submit, checking } = connect;
  const template = targetTemplate(target);
  const installed = target.kind === 'installed' ? target.inst : null;
  const problem = errors.form ?? errors.headers ?? errors.endpointIds;
  const defaultScopes = target.kind === 'catalog' ? target.template.oauthScopes : installed?.oauth?.defaultScopes;
  const copy = copyFor(method, targetName(target, values), target.kind === 'url', Boolean(savedText), Boolean(installed));

  // O campo com erro pode estar aqui ou no endereço, fora deste formulário.
  useEffect(() => {
    if (!Object.keys(errors).length) return;
    // Espera um quadro: o campo pode estar em uma seção que abre por causa do erro.
    const frame = requestAnimationFrame(() => document.querySelector<HTMLElement>('main [aria-invalid="true"]')?.focus());
    return () => cancelAnimationFrame(frame);
  }, [errors]);

  return (
    <form noValidate onSubmit={(event) => { event.preventDefault(); if (!checking) void submit(); }}>
      <h2 className="text-[16px] leading-6 text-[var(--title)]">{copy.title}</h2>
      <p className="mt-1 text-[14px] leading-5">{copy.text}</p>

      {savedText ? (
        <div className="mt-4 flex max-w-[560px] items-center justify-between gap-2 rounded-[var(--radius-control)] bg-[var(--background)] p-1 pl-3 text-[13px] text-[var(--title)]">
          <span className="flex min-w-0 items-center gap-2 [overflow-wrap:anywhere]"><Check className="size-4 shrink-0 text-[var(--positive)]" aria-hidden="true" />{savedText}</span>
          <Button type="button" variant="ghost" className="max-lg:h-10" onClick={change}>Trocar</Button>
        </div>
      ) : (
        <div className="mt-4 max-w-[560px] empty:hidden">
          {method === 'bearer' && (
            <FormField id="connect-token" label="Token" error={errors.token} hint="Vai no header Authorization, como Bearer.">
              <SecretInput className="h-10" value={values.token} onChange={(event) => edit({ token: event.target.value })} />
            </FormField>
          )}
          {method === 'key' && <HeaderFields rows={values.headers} onChange={(headers) => edit({ headers })} />}
          {method === 'app' && (
            <OAuthClientFields
              value={values.oauth}
              onChange={(oauth) => edit({ oauth })}
              errors={errors}
              callbackUrl={registration?.callbackUrl ?? installed?.oauth?.callbackUrl}
              hasClientSecret={installed?.oauth?.hasClientSecret}
              defaultScopes={defaultScopes}
              templateClient={installed?.oauth?.templateClient || (target.kind === 'catalog' && (target.template.hasStaticOAuthClient || target.template.official))}
              required
              guide={registration?.guide}
            />
          )}
          {method === 'endpoints' && <EndpointScope value={values.endpointIds} onChange={(endpointIds) => edit({ endpointIds })} />}
          {method !== 'endpoints' && Boolean(template?.configSchema.length) && (
            <div className={method === 'app' ? 'mt-4' : undefined}>
              <ConfigFields schema={template!.configSchema} values={values.fields} onChange={(fields) => edit({ fields })} errors={errors} secretKeysSet={installed?.config.secretKeysSet} />
            </div>
          )}
          {method === 'oauth' && (
            <details className="text-[13px]" open={errors.oauthScopes ? true : undefined}>
              <summary className="w-fit rounded-sm py-1 font-[475] text-[var(--title)] max-lg:py-2.5">Escopos <span className="font-normal text-[var(--muted)]">(opcional)</span></summary>
              <div className="mt-2"><ScopesField value={values.oauth.scopes} onChange={(scopes) => edit({ oauth: { ...values.oauth, scopes } })} defaultScopes={defaultScopes} error={errors.oauthScopes} /></div>
            </details>
          )}
        </div>
      )}

      {!installed && <div className="max-w-[560px]"><ConnectOptions target={target} connect={connect} /></div>}

      {problem && <p role="alert" className="mt-4 flex max-w-[560px] items-start gap-2 text-[13px] leading-5 text-[var(--danger)]"><CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{problem}</p>}
      {/* Em formulário longo o botão fica à vista enquanto os campos rolam. */}
      <div className="mt-2 bg-[var(--tile)] py-2 lg:sticky lg:-bottom-6">
        <Button type="submit" size="lg" disabled={checking} className="h-auto min-h-10 max-w-full whitespace-normal py-2 max-sm:w-full">{copy.submit}</Button>
      </div>
      <p className="mt-2 flex items-center gap-2 text-[13px] text-[var(--muted)]"><Lock className="size-4 shrink-0" aria-hidden="true" />{copy.safe}</p>
    </form>
  );
}
