'use client';

import * as React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from './api';

/** GET simples com estado de carregamento, erro e recarga. */
export function useApi<T>(path: string | null, opts: { pollMs?: number } = {}) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(path));
  const latest = useRef(0);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (!path) return;
    const request = ++latest.current;
    try {
      const value = await api.get<T>(path, signal);
      if (request === latest.current) {
        setData(value);
        setError(null);
      }
    } catch (err) {
      if (request === latest.current) setError(errorMessage(err));
    } finally {
      if (request === latest.current) setLoading(false);
    }
  }, [path]);
  const reload = useCallback(() => refresh(), [refresh]);

  useEffect(() => {
    setError(null);
    setData(undefined);
    setLoading(Boolean(path));
    void reload();
    return () => {
      latest.current++;
    };
  }, [reload, path]);

  useEffect(() => {
    if (!opts.pollMs) return;
    let polling = false;
    const refreshVisible = async () => {
      if (document.hidden || polling) return;
      polling = true;
      try { await refresh(AbortSignal.timeout(30_000)); } finally { polling = false; }
    };
    const t = setInterval(refreshVisible, opts.pollMs);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [opts.pollMs, refresh]);

  return { data, error, loading, reload, setData };
}

export function formatDate(value: string | null | undefined, withTime = true) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('pt-BR', withTime ? { dateStyle: 'short', timeStyle: 'short' } : { dateStyle: 'medium' }).format(
    new Date(value),
  );
}

export function relativeTime(value: string | null | undefined) {
  if (!value) return 'nunca';
  const diff = (Date.now() - new Date(value).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
  if (diff < 60) return 'agora';
  if (diff < 3600) return rtf.format(-Math.round(diff / 60), 'minute');
  if (diff < 86400) return rtf.format(-Math.round(diff / 3600), 'hour');
  return rtf.format(-Math.round(diff / 86400), 'day');
}

export function slugify(value: string) {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/**
 * UX-01: quantos itens de altura fixa cabem na área do elemento (que deve ser flex-1/min-h-0 dentro do shell).
 * A lista passa a paginar por "telas cheias", sem gerar scroll.
 */
export function useFitCount(
  ref: React.RefObject<HTMLElement | null>,
  itemHeight: number,
  options: { gap?: number; min?: number; columns?: number; reserve?: number; minColumnWidth?: number; columnGap?: number; padX?: number } = {},
) {
  const { gap = 0, min = 3, columns: fixedColumns = 1, reserve = 0, minColumnWidth, columnGap = 0, padX = 0 } = options;
  const [count, setCount] = React.useState<number | null>(null);
  // O contêiner costuma surgir só depois do carregamento (skeleton antes): acompanha quando o nó muda.
  const [node, setNode] = React.useState<HTMLElement | null>(null);
  React.useLayoutEffect(() => {
    if (ref.current !== node) setNode(ref.current);
  });
  React.useEffect(() => {
    const el = node;
    if (!el) return;
    const main = el.closest('main');
    const compute = () => {
      // Espaço que realmente sobra na tela: o menor entre a altura do contêiner e o que cabe até o fim do <main>.
      // Sem isso, um contêiner que cresce com o conteúdo "cabe" tudo e o excesso é cortado (UX-01: nunca cortar).
      const pad = main ? parseFloat(getComputedStyle(main.firstElementChild ?? main).paddingBottom) || 16 : 0;
      const avail = main ? main.getBoundingClientRect().bottom - el.getBoundingClientRect().top - pad : Infinity;
      const h = Math.min(el.clientHeight, avail) - reserve;
      if (h <= 0) return;
      const rows = Math.max(min, Math.floor((h + gap) / (itemHeight + gap)));
      // Grade auto-fill: colunas pela largura real, como o CSS calcula.
      const columns = minColumnWidth
        ? Math.max(1, Math.floor((el.clientWidth - padX + columnGap) / (Math.min(minColumnWidth, el.clientWidth - padX) + columnGap)))
        : fixedColumns;
      setCount((prev) => (prev === rows * columns ? prev : rows * columns));
    };
    compute();
    const ro = new ResizeObserver(compute);
    ro.observe(el);
    if (main) ro.observe(main);
    return () => ro.disconnect();
  }, [node, itemHeight, gap, min, fixedColumns, reserve, minColumnWidth, columnGap, padX]);
  return count;
}
