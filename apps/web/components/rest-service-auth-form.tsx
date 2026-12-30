'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { toast } from 'react-toastify';
import { ErrorState } from '@/components/empty-state';
import { AdvancedFields } from '@/components/rest-auth/advanced-fields';
import { draftFromService, payloadFrom, type AuthDraft } from '@/components/rest-auth/draft';
import { LoginFields } from '@/components/rest-auth/login-fields';
import { MethodList } from '@/components/rest-auth/method-list';
import { BearerFields, OAuthFields } from '@/components/rest-auth/oauth-fields';
import { TokenStatus, type AuthBusy } from '@/components/rest-auth/token-status';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import type { RestEndpointSummary, RestServiceSummary } from '@/lib/types';
import { cn } from '@/lib/utils';

export interface RestServiceAuthFormProps {
  service: RestServiceSummary;
  endpoints: RestEndpointSummary[];
  onSaved: (service: RestServiceSummary) => void;
  /** Fecha o diálogo, quando o formulário abre em um. */
  onCancel?: () => void;
  layout?: 'page' | 'dialog';
}

/** Token de uma API: o jeito de autenticar à esquerda e só os campos dele à direita. */
export function RestServiceAuthForm({ service, endpoints, onSaved, onCancel, layout = 'page' }: RestServiceAuthFormProps) {
  const [draft, setDraft] = useState<AuthDraft>(() => draftFromService(service));
  const [busy, setBusy] = useState<AuthBusy>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const auth = service.auth;
  const login = draft.type === 'oauth2_authorization_code';
  const fieldProps = { draft, patch: (change: Partial<AuthDraft>) => setDraft((current) => ({ ...current, ...change })), errors };

  // Depois de salvar, o servidor devolve a configuração sem os segredos: a tela volta a partir dela.
  useEffect(() => setDraft(draftFromService(service)), [service]);

  async function attempt(action: Exclude<AuthBusy, null>, work: () => Promise<void>) {
    setBusy(action);
    setErrors({});
    setError('');
    try {
      await work();
    } catch (cause) {
      setErrors(fieldErrors(cause));
      setError(errorMessage(cause));
    }
    setBusy(null);
  }

  const save = () => api.patch<RestServiceSummary>(`/rest-services/${service.id}/auth`, payloadFrom(draft));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void attempt('save', async () => {
      onSaved(await save());
      toast.success(draft.type === 'none' ? 'A API não usa mais token.' : 'Autenticação salva.');
    });
  };

  const saveAndTest = () => attempt('refresh', async () => {
    onSaved(await save());
    const result = await api.post<{ service: RestServiceSummary; durationMs: number }>(`/rest-services/${service.id}/auth/refresh`);
    onSaved(result.service);
    toast.success(`A API entregou o token em ${result.durationMs.toLocaleString('pt-BR')} ms.`);
  });

  const saveAndConnect = () => attempt('connect', async () => {
    onSaved(await save());
    const { authorizeUrl } = await api.post<{ authorizeUrl: string }>(`/rest-services/${service.id}/auth/oauth/start`);
    window.location.href = authorizeUrl;
  });

  async function disconnect() {
    const needsLogin = auth?.type === 'oauth2_authorization_code';
    if (needsLogin && !(await confirmAction({
      title: 'Apagar o acesso a esta conta?', description: 'Os agentes deixam de chamar esta API até alguém entrar de novo na conta do provedor.', confirmLabel: 'Apagar token', destructive: true,
    }))) return;
    await attempt('disconnect', async () => {
      onSaved(await api.post<RestServiceSummary>(`/rest-services/${service.id}/auth/disconnect`));
      toast.success('Token apagado.');
    });
  }

  return (
    <form onSubmit={submit} noValidate className={cn('grid items-start gap-x-12 gap-y-6', layout === 'page' && 'lg:grid-cols-[minmax(260px,320px)_minmax(0,880px)]')}>
      <MethodList value={draft.type} onChange={(type) => { setErrors({}); setError(''); setDraft({ ...draft, type }); }} />
      <div className="grid min-w-0 gap-5">
        {auth && auth.type !== 'none' && auth.type === draft.type && <TokenStatus auth={auth} busy={busy} onRefresh={() => void saveAndTest()} onConnect={() => void saveAndConnect()} onDisconnect={() => void disconnect()} />}
        {draft.type === 'none' && <p className="max-w-[72ch] text-[14px] leading-5">Nada a preencher aqui. {service.definitionId ? 'As chaves ficam nos cabeçalhos da instância.' : 'Se a API pedir uma chave, coloque nos cabeçalhos de cada endpoint ou escolha um token fixo.'}</p>}
        {draft.type === 'bearer_token' && <BearerFields {...fieldProps} />}
        {(draft.type === 'oauth2_client_credentials' || login) && <OAuthFields {...fieldProps} login={login} callbackUrl={auth?.callbackUrl} />}
        {draft.type === 'custom_token' && <LoginFields {...fieldProps} endpoints={endpoints} serviceId={service.id} />}
        {draft.type !== 'none' && <AdvancedFields {...fieldProps} />}
        {error && <ErrorState message={error} />}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" size="lg" loading={busy === 'save'} disabled={Boolean(busy)}>Salvar</Button>
          {login && <Button type="button" size="lg" variant="outline" loading={busy === 'connect'} disabled={Boolean(busy)} onClick={() => void saveAndConnect()}><ExternalLink aria-hidden="true" /> Salvar e entrar na conta</Button>}
          {(draft.type === 'oauth2_client_credentials' || draft.type === 'custom_token') && <Button type="button" size="lg" variant="outline" loading={busy === 'refresh'} disabled={Boolean(busy)} onClick={() => void saveAndTest()}><RefreshCw aria-hidden="true" /> Salvar e testar</Button>}
          {onCancel && <Button type="button" size="lg" variant="ghost" onClick={onCancel}>Fechar</Button>}
        </div>
      </div>
    </form>
  );
}
