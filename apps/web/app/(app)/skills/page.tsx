'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Library } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { Pending, SkeletonRows } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import type { SkillOption } from '@/components/skill-picker';
import { api, errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import type { SkillPackage } from '@/lib/skill-packages';

type Job = {id: string; source: string; plugin: boolean; status: 'queued' | 'running' | 'ready' | 'failed'; error: string | null; packageId: string | null; revisionId: string | null};

export default function SkillsPage() {
  const router = useRouter();
  const packages = useApi<SkillPackage[]>('/skills/packages');
  const [editedSource, setSource] = useState<string | null>(null);
  const [editedType, setType] = useState<string | null>(null);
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
  const type = editedType ?? (currentJob?.plugin ? 'plugin' : 'skills');
  const retryingSource = currentJob?.status === 'failed' && source.trim() === currentJob.source && Boolean(currentJob.plugin) === (type === 'plugin');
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
      const imported = await api.post<{id: string}>('/skills/imports', {source: source.trim(), ...(type === 'plugin' ? {plugin: true} : {})});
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

  const published = useApi<SkillOption[]>('/grants/skills');
  const counts = new Map<string, number>();
  for (const sk of published.data ?? []) if (sk.packageId) counts.set(sk.packageId, (counts.get(sk.packageId) ?? 0) + 1);
  const [q, setQ] = useState('');
  const list = (packages.data ?? []).filter((p) => !q.trim() || `${p.name} ${p.sourceKey}`.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Skills e plugins" description="Importe um pacote, publique a revisão e libere as skills ou plugins por credencial." />
      <form onSubmit={importSource} className="mb-3 flex shrink-0 flex-wrap items-start gap-2">
        <SearchSelect aria-label="Tipo de pacote" value={type} onValueChange={setType} disabled={submitting || poll}>
          <option value="skills">Skills</option>
          <option value="plugin">Plugins completos</option>
        </SearchSelect>
        <div className="min-w-[240px] flex-1">
          <label htmlFor="skill-source" className="sr-only">Repositório ou comando de instalação</label>
          <Input id="skill-source" value={source} onChange={e => setSource(e.target.value)} placeholder={type === 'plugin' ? 'URL pública do repositório ou da pasta do plugin no GitHub' : 'https://github.com/dono/repo  ·  …/tree/main/pasta  ·  npx skills add dono/repo'} required maxLength={2048} />
        </div>
        <Button type="submit" loading={submitting || poll} disabled={!source.trim()}>{retryingSource ? 'Tentar novamente' : type === 'plugin' ? 'Importar plugins' : 'Importar pacote'}</Button>
      </form>
      {poll && <Pending className="mb-3" label="Importando: baixando o pacote e verificando os arquivos" />}
      {(error || job.error || importError) && <div className="mb-3"><ErrorState message={error || job.error || importError || ''} onRetry={job.error ? () => { setPoll(true); void job.reload(); } : undefined} /></div>}

      {packages.loading && <SkeletonRows count={6} />}
      {packages.error && <ErrorState message={packages.error} onRetry={() => void packages.reload()} />}
      {packages.data?.length === 0 && <EmptyState icon={Library} title="Nenhum pacote importado" description="Cole o link de um repositório com skills ou com um manifesto de plugin do Codex ou Claude Code." />}
      {packages.data && packages.data.length > 0 && (
        <section aria-label="Pacotes importados" className="flex min-h-0 flex-1 flex-col gap-2">
          <div className="flex shrink-0 items-center gap-2">
            <h2 className="text-[14px] font-semibold text-[var(--title)]">Pacotes ({packages.data.length})</h2>
            {packages.data.length > 6 && <Input type="search" aria-label="Buscar pacote" placeholder="Buscar pacote…" className="ml-auto max-w-xs" value={q} onChange={(e) => setQ(e.target.value)} />}
          </div>
          <ul className="relative grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3 overflow-y-auto">
            {list.map(pkg => {
              const n = counts.get(pkg.id) ?? 0;
              const plugin = pkg.sourceKey.startsWith('plugin:');
              return (
                <li key={pkg.id}>
                  <Link href={'/skills/' + pkg.id} className="flex h-full flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 hover:border-[var(--border-strong)]">
                    <span className="flex items-start justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-warm)] text-[var(--accent-strong)]"><Library className="size-4" aria-hidden /></span>
                        <span className="min-w-0">
                          <strong className="block truncate text-[14px] text-[var(--title)]">{pkg.name.split('/').pop()}</strong>
                          <span className="block truncate text-[12px] text-[var(--muted)]">{pkg.name.includes('/') ? pkg.name.split('/')[0] : pkg.sourceKey}</span>
                        </span>
                      </span>
                      <Badge variant={pkg.publishedRevisionId ? 'positive' : 'warning'}>{pkg.publishedRevisionId ? 'Publicado' : 'Em revisão'}</Badge>
                    </span>
                    <span className="flex items-center justify-between text-[12.5px] text-[var(--muted)]">
                      <span>{pkg.publishedRevisionId ? `${n} ${plugin ? 'plugin(s) publicado(s)' : 'skill(s) publicada(s)'}` : plugin ? 'Escolha os plugins e publique' : 'Escolha as skills e publique'}</span>
                      <ArrowRight className="size-3.5" aria-hidden />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
