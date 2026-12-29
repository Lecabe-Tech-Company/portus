'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'react-toastify';
import type { ConnectorFix } from '@/components/connector/diagnosis';
import { reconnectHref } from '@/components/connector/connector-summary';
import { ApiError, api, errorMessage } from '@/lib/api';
import type { InstallationDetail } from '@/lib/types';

/** Ações da página do conector. `busy` diz qual está rodando, para travar só o botão dela. */
export function useConnectorActions(id: string, { reload, openSettings, openErrors }: { reload: () => Promise<unknown>; openSettings: () => void; openErrors: () => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  async function run(kind: string, action: () => Promise<void>) {
    setBusy(kind);
    try {
      await action();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    await reload();
    setBusy(null);
  }

  const refresh = () => run('refresh', async () => {
    const { status } = await api.post<InstallationDetail>(`/installations/${id}/refresh`);
    // A API responde 200 mesmo quando o servidor do conector não atende; quem diz é o estado.
    if (status === 'ok') toast.success('Ferramentas atualizadas.');
    else toast.error('Não foi possível atualizar. Veja o motivo no topo da página.');
  });

  const upgrade = () => run('upgrade', async () => {
    await api.post(`/installations/${id}/upgrade`);
    toast.success('Conector atualizado.');
  });

  const enable = () => run('enable', async () => {
    await api.patch(`/installations/${id}`, { enabled: true });
  });

  async function authorize() {
    setBusy('authorize');
    try {
      const { authorizationUrl } = await api.post<{ authorizationUrl?: string }>(`/installations/${id}/oauth/start`);
      if (authorizationUrl) {
        window.location.href = authorizationUrl;
        return;
      }
      toast.success('Conectado.');
      await reload();
    } catch (err) {
      // O provedor exige app próprio: leva direto ao formulário em vez de só avisar.
      if (err instanceof ApiError && err.code === 'oauth_client_required') router.push(reconnectHref(id));
      else toast.error(errorMessage(err));
    }
    setBusy(null);
  }

  const fix = (kind: ConnectorFix) => {
    if (kind === 'authorize') void authorize();
    if (kind === 'enable') void enable();
    if (kind === 'settings') openSettings();
    if (kind === 'errors') openErrors();
  };

  return { busy, refresh, upgrade, fix };
}
