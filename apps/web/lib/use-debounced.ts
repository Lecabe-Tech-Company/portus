'use client';

import { useEffect, useState } from 'react';

/** Valor que só muda depois de uma pausa: evita um pedido ao servidor por tecla. */
export function useDebounced<T>(value: T, delay = 250) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
}
