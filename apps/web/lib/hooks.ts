'use client';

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
