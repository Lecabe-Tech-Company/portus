'use client';

import { useSyncExternalStore } from 'react';

/** Abaixo deste limite a navegação vira a barra de baixo, e a rua mostra uma instância por vez. */
const NARROW = '(max-width: 1023px)';

function subscribe(onChange: () => void) {
  const query = window.matchMedia(NARROW);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

export const useNarrow = () => useSyncExternalStore(subscribe, () => window.matchMedia(NARROW).matches, () => false);
