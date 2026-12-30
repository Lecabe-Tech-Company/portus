'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PickerItem } from '@/components/mcp-picker';
import type { SkillOption } from '@/components/skill-picker';
import { ApiError, api, errorMessage } from '@/lib/api';
import { fetchMe } from '@/lib/auth';

export type ConsentRequest = {
  clientName: string;
  redirectHost: string;
  scopes: string[];
  skills?: SkillOption[];
  canGrantAdminTools?: boolean;
  installations: PickerItem[];
};

/** A resposta pode chegar depois de a pessoa sair da página ou abrir outro pedido: nesse caso, é ignorada. */
function isCurrent(id: string, signal: AbortSignal) {
  return !signal.aborted && window.location.pathname === '/oauth/consent'
    && (new URLSearchParams(window.location.search).get('req') ?? '') === id;
}

/** Carrega o pedido de acesso (passando pela entrada, se preciso) e envia a resposta da pessoa. */
export function useConsentRequest(id: string) {
  const lifetime = useRef<AbortController | null>(null);
  const [request, setRequest] = useState<ConsentRequest | null>(null);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState<'approve' | 'deny' | null>(null);
  const [done, setDone] = useState<'approve' | 'deny' | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    void (async () => {
      const me = await fetchMe();
      if (!isCurrent(id, controller.signal)) return;
      const here = encodeURIComponent(window.location.pathname + window.location.search);
      if (me.mfaPending) return void (window.location.href = `/mfa?next=${here}`);
      if (!me.user) return void (window.location.href = `/login?next=${here}`);
      setEmail(me.user.email);
      try {
        const data = await api.get<ConsentRequest>(`/oauth/requests/${encodeURIComponent(id)}`);
        if (isCurrent(id, controller.signal)) setRequest(data);
      } catch (err) {
        if (!isCurrent(id, controller.signal)) return;
        setError(err instanceof ApiError && err.status === 404 ? 'Este pedido expirou. Volte ao seu agente e conecte de novo.' : errorMessage(err));
      }
    })();
    return () => controller.abort();
  }, [id]);

  const decide = useCallback(async (kind: 'approve' | 'deny', body: object = {}) => {
    const signal = lifetime.current?.signal;
    if (!signal || !isCurrent(id, signal)) return;
    setSending(kind);
    setError(null);
    try {
      const { redirectUrl } = await api.post<{ redirectUrl: string }>(`/oauth/requests/${encodeURIComponent(id)}/${kind}`, body);
      if (!isCurrent(id, signal)) return;
      // Agente que abre por link próprio (cursor://) deixa esta página no lugar: ela precisa dizer que acabou.
      setDone(kind);
      window.location.href = redirectUrl;
    } catch (err) {
      if (!isCurrent(id, signal)) return;
      setError(errorMessage(err));
      setSending(null);
    }
  }, [id]);

  return { request, email, error, sending, done, decide };
}
