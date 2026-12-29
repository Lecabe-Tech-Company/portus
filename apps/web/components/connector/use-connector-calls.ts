'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import type { CallLog } from '@/lib/types';

const PAGE_SIZE = 50;

interface CallPage {
  items: CallLog[];
  nextBefore: string | null;
}

/** Chamadas do conector, da mais nova para a mais antiga, em páginas do servidor. */
export function useConnectorCalls(installationId: string) {
  const [items, setItems] = useState<CallLog[]>();
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const load = useCallback(async (before: string | null) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const page = await api.get<CallPage>(`/logs?installationId=${installationId}&limit=${PAGE_SIZE}${before ? `&before=${encodeURIComponent(before)}` : ''}`);
      setItems((current) => (before ? [...(current ?? []), ...page.items] : page.items));
      setNext(page.nextBefore);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
    busy.current = false;
  }, [installationId]);

  useEffect(() => void load(null), [load]);

  return { items, error, hasMore: Boolean(next), loadMore: () => load(next), retry: () => load(items ? next : null) };
}
