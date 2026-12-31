'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import type { CallLog, CallStatus } from '@/lib/types';
import { PROBLEM_STATUSES } from './call-result';
import { PERIODS, type Period } from './periods';

/** Maior página que o servidor aceita. */
const PAGE_SIZE = 200;
/** Páginas buscadas sem pedir. O filtro de problemas abre uma leitura por resultado, por isso busca menos em cada. */
const AUTO_PAGES = { single: 5, problems: 2 };

export type StatusFilter = CallStatus | 'problem' | '';

export interface CallFilters {
  installationId: string;
  grantId: string;
  status: StatusFilter;
  period: Period;
}

interface Stream {
  status: string;
  before: string | null;
  done: boolean;
}

interface Loaded {
  calls: CallLog[];
  streams: Stream[];
  /** Fim da janela: o instante da leitura. */
  until: number;
  since: number;
  /** Última chamada antes da janela, para orientar quando a janela está vazia. */
  previous: CallLog | null;
}

async function readStream(stream: Stream, filters: CallFilters, since: number, pages: number) {
  const calls: CallLog[] = [];
  let { before, done } = stream;
  for (let page = 0; page < pages && !done; page++) {
    const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
    if (filters.installationId) query.set('installationId', filters.installationId);
    if (filters.grantId) query.set('grantId', filters.grantId);
    if (stream.status) query.set('status', stream.status);
    if (before) query.set('before', before);
    const { items, nextBefore } = await api.get<{ items: CallLog[]; nextBefore: string | null }>(`/logs?${query}`);
    calls.push(...items);
    before = nextBefore;
    done = !nextBefore || Date.parse(nextBefore) <= since;
  }
  return { calls, stream: { ...stream, before, done } };
}

/** Junta as leituras em ordem. O(n log n), com n = chamadas carregadas. */
function merge(current: CallLog[], results: CallLog[][]) {
  const byId = new Map(current.map((call) => [call.id, call]));
  for (const call of results.flat()) byId.set(call.id, call);
  return [...byId.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

/**
 * Chamadas de um período, da mais nova para a mais antiga. Busca sozinho as primeiras páginas;
 * `loadOlder` continua do ponto em que parou, até o começo do período.
 */
export function useCalls(filters: CallFilters, enabled: boolean) {
  const { installationId, grantId, status, period } = filters;
  const [state, setState] = useState<{ key: string; loaded: Loaded | null; error: string | null }>({ key: '', loaded: null, error: null });
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const key = [installationId, grantId, status, period].join('|');

  const read = useCallback(async (from: Loaded | null) => {
    const current = ++request.current;
    const active = { installationId, grantId, status, period };
    const problems = status === 'problem';
    const until = from?.until ?? Date.now();
    const since = from?.since ?? until - PERIODS[period].ms;
    const streams = from?.streams ?? (problems ? PROBLEM_STATUSES : [status]).map((item) => ({ status: item, before: null, done: false }));
    const pages = from ? 1 : problems ? AUTO_PAGES.problems : AUTO_PAGES.single;
    setBusy(true);
    try {
      const results = await Promise.all(streams.map((stream) => readStream(stream, active, since, pages)));
      if (current !== request.current) return;
      const all = merge(from?.calls ?? [], results.map((result) => result.calls));
      const calls = all.filter((call) => Date.parse(call.createdAt) >= since);
      setState({ key, error: null, loaded: { calls, until, since, streams: results.map((result) => result.stream), previous: all[calls.length] ?? null } });
    } catch (cause) {
      if (current === request.current) setState((previous) => ({ key, loaded: previous.key === key ? previous.loaded : null, error: errorMessage(cause) }));
    } finally {
      if (current === request.current) setBusy(false);
    }
  }, [installationId, grantId, status, period, key]);

  useEffect(() => {
    if (!enabled) return;
    void read(null);
    return () => { request.current++; };
  }, [enabled, read]);

  // Dado de outro filtro não aparece enquanto o novo carrega.
  const loaded = state.key === key ? state.loaded : null;
  const pending = loaded?.streams.filter((stream) => !stream.done) ?? [];
  // Leituras paralelas param em pontos diferentes: só vale o trecho que todas já cobriram.
  const coveredSince = Math.max(loaded?.since ?? 0, ...pending.map((stream) => Date.parse(stream.before ?? '')));
  return {
    calls: loaded && (pending.length ? loaded.calls.filter((call) => Date.parse(call.createdAt) >= coveredSince) : loaded.calls),
    from: coveredSince,
    until: loaded?.until ?? 0,
    previous: loaded?.previous ?? null,
    complete: !pending.length,
    error: state.key === key ? state.error : null,
    busy,
    reload: () => void read(null),
    loadOlder: () => { if (loaded && !busy) void read(loaded); },
  };
}

export type Calls = ReturnType<typeof useCalls>;
