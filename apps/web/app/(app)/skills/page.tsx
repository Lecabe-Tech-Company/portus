'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Library } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api, errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import type { SkillPackage } from '@/lib/skill-packages';

type Job = {id: string; source: string; status: 'queued' | 'running' | 'ready' | 'failed'; error: string | null; packageId: string | null; revisionId: string | null};

export default function SkillsPage() {
  const router = useRouter();
  const packages = useApi<SkillPackage[]>('/skills/packages');
  const [editedSource, setSource] = useState<string | null>(null);
  const [jobId, setJobId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [poll, setPoll] = useState(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const saved = new URLSearchParams(window.location.search).get('import');
    if (saved && /^[\w-]{1,64}$/.test(saved)) { setJobId(saved); setPoll(true); }
    return () => { mounted.current = false; };
  }, []);
  const job = useApi<Job>(jobId ? '/skills/imports/' + encodeURIComponent(jobId) : null, {pollMs: poll ? 1800 : undefined});
  const currentJob = job.data?.id === jobId ? job.data : undefined;
  const source = editedSource ?? currentJob?.source ?? '';
  const retryingSource = currentJob?.status === 'failed' && source.trim() === currentJob.source;
  const previousError = retryingSource && !submitting ? currentJob.error : null;
  const importError = previousError?.startsWith('Skills têm o mesmo nome.')
    ? 'A importação anterior encontrou skills com o mesmo nome. Tente novamente para revisar as pastas deste pacote.'
    : previousError;
  useEffect(() => {
    if (job.error || job.data?.status === 'failed' || job.data?.status === 'ready') setPoll(false);
    if (job.data?.status === 'ready' && job.data.packageId && job.data.revisionId) {
      router.replace('/skills/' + job.data.packageId + '?revision=' + job.data.revisionId);
    }
  }, [job.data, job.error, router]);

  async function importSource(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const imported = await api.post<{id: string}>('/skills/imports', {source: source.trim()});
      if (!mounted.current || window.location.pathname !== '/skills') return;
      window.history.replaceState(null, '', '/skills?import=' + encodeURIComponent(imported.id));
      setJobId(imported.id);
      setPoll(true);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <PageHeader title="Skills" description="Importe instruções e arquivos para seus agentes usarem pelo MCP do Plugway." />
      <form onSubmit={importSource} className="grid gap-3 border-b border-[var(--border)] pb-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        <FormField id="skill-source" label="Repositório ou comando de instalação" hint="Cole o link de um repositório público do GitHub ou um comando npx compatível.">
          <Input value={source} onChange={e => setSource(e.target.value)} placeholder="https://github.com/mattpocock/skills" required maxLength={2048} />
        </FormField>
        <Button type="submit" className="sm:mt-7" loading={submitting || poll} disabled={!source.trim()}>{retryingSource ? 'Tentar importação novamente' : 'Importar pacote'}</Button>
      </form>
      {poll && <p role="status" className="my-3 text-sm">Preparando a revisão e verificando os arquivos…</p>}
      {(error || job.error || importError) && <ErrorState message={error || job.error || importError || ''} onRetry={job.error ? () => { setPoll(true); void job.reload(); } : undefined} />}
      <section className="mt-6">
        <h2 className="mb-3 text-lg font-semibold">Pacotes importados</h2>
        {packages.loading && <Skeleton className="h-28" />}
        {packages.error && <ErrorState message={packages.error} onRetry={() => void packages.reload()} />}
        {packages.data?.length === 0 && <EmptyState icon={Library} title="Nenhum pacote importado" description="Importe o primeiro pacote para revisar suas skills antes de publicá-las." />}
        <ul className="divide-y divide-[var(--border)]">
          {packages.data?.map(pkg => <li key={pkg.id}>
            <Link href={'/skills/' + pkg.id} className="flex items-center justify-between gap-4 py-4">
              <span className="min-w-0"><strong className="block break-words">{pkg.name}</strong><span className="break-all text-sm text-[var(--muted)]">{pkg.sourceKey}</span></span>
              <span className="flex shrink-0 items-center gap-2 text-sm">{pkg.publishedRevisionId ? 'Publicado' : 'Em revisão'} <ArrowRight size={16} aria-hidden /></span>
            </Link>
          </li>)}
        </ul>
      </section>
    </>
  );
}
