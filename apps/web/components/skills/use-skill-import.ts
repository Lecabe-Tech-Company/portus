'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';

export interface ImportJob {
  id: string;
  source: string;
  plugin: boolean;
  status: 'queued' | 'running' | 'ready' | 'failed';
  error: string | null;
  packageId: string | null;
  revisionId: string | null;
}

export type PackageType = 'skills' | 'plugin';

const POLL_MS = 1800;

/** Importação acompanhada pelo id no endereço: recarregar a página ou voltar depois continua de onde estava. */
export function useSkillImport(onReady: (href: string) => void) {
  const [editedSource, setSource] = useState<string | null>(null);
  const [editedType, setType] = useState<PackageType | null>(null);
  const [jobId, setJobId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [polling, setPolling] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(false);
  const ready = useRef(onReady);
  ready.current = onReady;

  useEffect(() => {
    mounted.current = true;
    const saved = new URLSearchParams(window.location.search).get('import');
    if (saved && /^[\w-]{1,64}$/.test(saved)) { setJobId(saved); setPolling(true); }
    return () => { mounted.current = false; };
  }, []);

  const job = useApi<ImportJob>(jobId ? `/skills/imports/${encodeURIComponent(jobId)}` : null, { pollMs: polling ? POLL_MS : undefined });
  const current = job.data?.id === jobId ? job.data : undefined;
  const source = editedSource ?? current?.source ?? '';
  const type: PackageType = editedType ?? (current?.plugin ? 'plugin' : 'skills');
  const retrying = current?.status === 'failed' && source.trim() === current.source && Boolean(current.plugin) === (type === 'plugin');
  const failure = retrying && !submitting ? current.error : null;

  useEffect(() => {
    if (job.error || job.data?.status === 'failed' || job.data?.status === 'ready') setPolling(false);
    if (job.data?.status === 'ready' && job.data.packageId && job.data.revisionId) {
      ready.current(`/skills/${job.data.packageId}?revision=${job.data.revisionId}`);
    }
  }, [job.data, job.error]);

  const submit = useCallback(async () => {
    setError('');
    setSubmitting(true);
    try {
      const imported = await api.post<{ id: string }>('/skills/imports', { source: source.trim(), ...(type === 'plugin' ? { plugin: true } : {}) });
      // Terminar depois que a pessoa saiu não pode mexer na tela nova.
      if (!mounted.current || window.location.pathname !== '/skills') return;
      window.history.replaceState(null, '', `/skills?import=${encodeURIComponent(imported.id)}`);
      setJobId(imported.id);
      setPolling(true);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  }, [source, type]);

  // Pronta, a importação segue "trabalhando" até a revisão abrir: o formulário não volta vazio no meio do caminho.
  const finishing = current?.status === 'ready';
  return {
    source, setSource, type, setType, submit, retrying,
    running: submitting || polling || finishing,
    /** Só enquanto trabalha; o fim leva à revisão. */
    status: polling || finishing ? current?.status ?? 'queued' : undefined,
    error: error || job.error || (failure?.startsWith('Skills têm o mesmo nome.')
      ? 'A importação anterior encontrou Skills com o mesmo nome. Tente novamente para revisar as pastas deste pacote.'
      : failure) || '',
    retryStatus: job.error ? () => { setPolling(true); void job.reload(); } : undefined,
    opened: Boolean(jobId),
    /** Volta ao formulário vazio, para uma próxima importação. */
    reset: () => { setJobId(''); setSource(null); setType(null); },
  };
}

export type SkillImport = ReturnType<typeof useSkillImport>;
