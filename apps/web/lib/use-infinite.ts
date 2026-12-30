'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const DEFAULT_SIZE = 30;

/**
 * Mostra uma lista já carregada aos poucos: quando o fim chega perto da tela, entram mais `size` itens.
 * `resetKey` (busca, filtro ou aba) volta ao começo. Custo por página: O(size).
 *
 * Coloque `endRef` no elemento que fica depois do último item, por exemplo `<LoadMore ref={endRef} />`.
 */
export function useInfinite<T>(items: readonly T[], { size = DEFAULT_SIZE, resetKey }: { size?: number; resetKey?: string } = {}) {
  const [limit, setLimit] = useState({ count: size, key: resetKey });
  const count = limit.key === resetKey ? limit.count : size;
  const hasMore = items.length > count;
  const showMore = useCallback(
    () => setLimit((current) => ({ count: (current.key === resetKey ? current.count : size) + size, key: resetKey })),
    [resetKey, size],
  );
  const endRef = useEndReached<HTMLDivElement>(hasMore ? showMore : null);
  return { visible: items.slice(0, count), hasMore, showMore, endRef };
}

/** Chama `onReach` quando o elemento chega perto da área visível. `null` desliga. Serve também para páginas do servidor. */
export function useEndReached<E extends HTMLElement>(onReach: (() => void) | null) {
  const callback = useRef(onReach);
  callback.current = onReach;
  const observer = useRef<IntersectionObserver | null>(null);
  useEffect(() => () => observer.current?.disconnect(), []);
  return useCallback((node: E | null) => {
    observer.current?.disconnect();
    if (!node) return;
    observer.current = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) callback.current?.();
    }, { rootMargin: '160px' });
    observer.current.observe(node);
  }, []);
}
