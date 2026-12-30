'use client';

import { useCallback, useEffect, useState } from 'react';

/** Lista curta de textos guardada neste navegador. Sem armazenamento, vale só enquanto a tela está aberta. */
export function useStoredList(key: string, initial: string[] = []) {
  const [items, setItems] = useState(initial);
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (Array.isArray(saved)) setItems(saved.filter((item): item is string => typeof item === 'string'));
    } catch { /* conteúdo ilegível: começa do zero */ }
  }, [key]);
  const save = useCallback((next: string[]) => {
    setItems(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* navegador sem armazenamento */ }
  }, [key]);
  return [items, save] as const;
}
