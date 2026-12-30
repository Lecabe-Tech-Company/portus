'use client';

import { useEffect } from 'react';
import { toast } from 'react-toastify';
import { oauthReason } from '@/lib/api';

/** Depois do login no provedor, o servidor volta com o resultado na URL: avisa uma vez e limpa o endereço. */
export function useAuthNotice() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get('serviceAuth');
    if (!result) return;
    if (result === 'ok') toast.success('Conta conectada. O Plugway renova o acesso sozinho.');
    else toast.error(`A conta não foi conectada: ${oauthReason(params.get('reason'))}`, { autoClose: 12_000 });
    for (const key of ['serviceAuth', 'serviceId', 'reason']) params.delete(key);
    window.history.replaceState({}, '', `${window.location.pathname}${params.size ? `?${params}` : ''}`);
  }, []);
}
