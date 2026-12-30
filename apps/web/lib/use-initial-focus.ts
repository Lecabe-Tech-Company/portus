'use client';

import { useEffect, useRef } from 'react';

/**
 * Põe o cursor no campo quando ele aparece, sem rolar a página. `autoFocus` rolaria também os contêineres de fora.
 * Em tela de toque não faz nada: o teclado cobriria o que a pessoa ainda precisa ler.
 */
export function useInitialFocus<E extends HTMLElement>(enabled = true) {
  const ref = useRef<E>(null);
  useEffect(() => {
    if (enabled && window.matchMedia('(pointer: fine)').matches) ref.current?.focus({ preventScroll: true });
  }, [enabled]);
  return ref;
}
