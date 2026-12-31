'use client';

import { useState } from 'react';
import { toast } from 'react-toastify';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { api, errorMessage } from '@/lib/api';
import type { RestEndpointSummary, RestResponsePolicy } from '@/lib/types';
import { plural } from './model';
import type { RestApis } from './use-rest-apis';

/** Exclusões simultâneas: cada uma faz o servidor refazer o catálogo do conector. */
const DELETE_BATCH = 6;
/** Limite do servidor por pedido. */
const ENABLE_BATCH = 500;

/** Ativar, desativar e excluir endpoints, um ou vários. `busy` traz os ids em andamento, para travar só o que está mudando. */
export function useEndpointActions({ setEndpoints, reload }: Pick<RestApis, 'setEndpoints' | 'reload'>) {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());

  async function track(ids: string[], work: () => Promise<void>) {
    setBusy((current) => new Set([...current, ...ids]));
    try {
      await work();
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    } finally {
      const done = new Set(ids);
      setBusy((current) => new Set([...current].filter((id) => !done.has(id))));
    }
  }

  /** Muda na hora e desfaz se o servidor recusar. */
  async function setEnabled(targets: RestEndpointSummary[], enabled: boolean) {
    const ids = new Set(targets.filter((endpoint) => endpoint.enabled !== enabled).map((endpoint) => endpoint.id));
    if (!ids.size) return;
    const apply = (value: boolean) => setEndpoints((list) => list?.map((endpoint) => (ids.has(endpoint.id) ? { ...endpoint, enabled: value } : endpoint)));
    apply(enabled);
    const saved = await track([...ids], async () => {
      const all = [...ids];
      for (let start = 0; start < all.length; start += ENABLE_BATCH) {
        await api.post('/rest-endpoints/bulk-enabled', { ids: all.slice(start, start + ENABLE_BATCH), enabled });
      }
    });
    // Um lote pode ter entrado antes da falha: a lista do servidor diz o que valeu.
    if (!saved) { apply(!enabled); void reload(); }
    else if (ids.size > 1) toast.success(`${plural(ids.size, 'endpoint', 'endpoints')} ${enabled ? 'ativados' : 'desativados'}.`);
  }

  /** Liga ou desliga a sanitização de um endpoint. Muda na hora e desfaz se o servidor recusar. */
  async function setResponsePolicy(target: RestEndpointSummary, responsePolicy: RestResponsePolicy) {
    const apply = (value: RestResponsePolicy) => setEndpoints((list) => list?.map((endpoint) => (endpoint.id === target.id ? { ...endpoint, responsePolicy: value } : endpoint)));
    apply(responsePolicy);
    const saved = await track([target.id], async () => { await api.patch(`/rest-endpoints/${target.id}`, { responsePolicy }); });
    if (!saved) apply(target.responsePolicy);
  }

  /** O servidor só exclui de um em um; o que falhar continua na lista. Devolve se algo foi excluído. */
  async function remove(targets: RestEndpointSummary[], where: string) {
    const [first] = targets;
    if (!first) return false;
    const many = targets.length > 1;
    const confirmed = await confirmAction({
      title: many ? `Excluir ${targets.length} endpoints de ${where}?` : `Excluir ${first.name}?`,
      description: `Os agentes deixam de chamar ${many ? 'esses endpoints' : 'esse endpoint'} em ${where} na próxima tentativa. Não dá para desfazer.`,
      confirmLabel: 'Excluir',
      destructive: true,
    });
    if (!confirmed) return false;
    const removed = await track(targets.map((endpoint) => endpoint.id), async () => {
      const failed: PromiseRejectedResult[] = [];
      for (let start = 0; start < targets.length; start += DELETE_BATCH) {
        const batch = targets.slice(start, start + DELETE_BATCH);
        const results = await Promise.allSettled(batch.map((endpoint) => api.del(`/rest-endpoints/${endpoint.id}`)));
        failed.push(...results.filter((result) => result.status === 'rejected'));
      }
      await reload();
      if (failed.length === targets.length) throw failed[0].reason;
      if (failed.length) toast.warning(`${plural(failed.length, 'endpoint não foi excluído', 'endpoints não foram excluídos')}. Tente de novo.`);
      else toast.success(many ? `${targets.length} endpoints excluídos.` : 'Endpoint excluído.');
    });
    return removed;
  }

  return { busy, setEnabled, setResponsePolicy, remove };
}

export type EndpointActions = ReturnType<typeof useEndpointActions>;
