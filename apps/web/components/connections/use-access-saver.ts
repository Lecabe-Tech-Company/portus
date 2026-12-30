'use client';

import { useCallback, useRef } from 'react';
import { toast } from 'react-toastify';
import { api, errorMessage } from '@/lib/api';
import { accessOf, scopePayload, withAccess, type GrantAccess } from '@/lib/grant-access';
import { undoToast } from '@/lib/undo-toast';
import type { Grant, InstallationSummary } from '@/lib/types';

/** `saved` é o que o servidor confirmou; `wanted`, o que a tela mostra. */
interface Job { saved: GrantAccess; wanted: GrantAccess; running: boolean }

export type ChangeAccess = (update: (access: GrantAccess) => GrantAccess, message?: string) => void;

/**
 * Grava o acesso de uma conexão a cada mudança. O servidor troca a lista inteira de uma vez,
 * então só existe um envio por conexão: o que muda durante ele vai junto no próximo.
 * Assim uma resposta atrasada nunca desfaz uma escolha mais nova. Se falhar, a tela volta ao que está salvo.
 */
export function useAccessSaver(installations: InstallationSummary[], grants: Grant[], setGrants: (update: (current: Grant[] | undefined) => Grant[] | undefined) => void) {
  const jobs = useRef(new Map<string, Job>());
  const latest = useRef({ installations, grants });
  latest.current = { installations, grants };

  const show = useCallback((id: string, access: GrantAccess) => {
    setGrants((current) => current?.map((grant) => (grant.id === id ? withAccess(grant, access, latest.current.installations) : grant)));
  }, [setGrants]);

  const flush = useCallback(async (id: string, job: Job) => {
    if (job.running) return;
    job.running = true;
    while (job.wanted !== job.saved) {
      const sending = job.wanted;
      try {
        await api.patch(`/grants/${id}`, {
          ...(sending.scope !== job.saved.scope && { installations: scopePayload(sending.scope, latest.current.installations) }),
          ...(sending.skillIds !== job.saved.skillIds && { skillIds: sending.skillIds }),
          ...(sending.allowAdminTools !== job.saved.allowAdminTools && { allowAdminTools: sending.allowAdminTools }),
        });
        job.saved = sending;
      } catch (error) {
        job.wanted = job.saved;
        show(id, job.saved);
        toast.dismiss(`access-${id}`);
        toast.error(`A mudança não foi salva. ${errorMessage(error)}`);
      }
    }
    jobs.current.delete(id);
  }, [show]);

  return useCallback((id: string, update: (access: GrantAccess) => GrantAccess, message?: string) => {
    const apply = (next: (access: GrantAccess) => GrantAccess, text?: string) => {
      let job = jobs.current.get(id);
      if (!job) {
        const grant = latest.current.grants.find((item) => item.id === id);
        if (!grant) return;
        const saved = accessOf(grant);
        job = { saved, wanted: saved, running: false };
        jobs.current.set(id, job);
      }
      const before = job.wanted;
      job.wanted = next(before);
      show(id, job.wanted);
      void flush(id, job);
      if (text) undoToast(`access-${id}`, text, () => apply(() => before));
    };
    apply(update, message);
  }, [flush, show]);
}
