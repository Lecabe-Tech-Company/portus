'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ErrorState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { api, errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/hooks';
import type { PackageDetail, SkillRevision } from '@/lib/skill-packages';
import { Section } from './section';

/** De onde o pacote veio, com a busca de uma revisão nova. Pacote antigo sem origem pode ser vinculado aqui. */
export function PackageSource({ pkg, revision }: { pkg: PackageDetail; revision: SkillRevision }) {
  const router = useRouter();
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function update(event: React.FormEvent) {
    event.preventDefault();
    const pathname = window.location.pathname;
    setBusy(true);
    setError('');
    try {
      const job = await api.post<{ id: string }>(`/skills/packages/${pkg.id}/update`, pkg.source ? {} : { source: source.trim() });
      if (window.location.pathname === pathname) router.push('/skills?import=' + encodeURIComponent(job.id));
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  return (
    <Section title="Origem">
      <form className="grid justify-items-start gap-2" onSubmit={update}>
        {pkg.source
          ? /^https:\/\//i.test(pkg.source)
            ? <a href={pkg.source} target="_blank" rel="noreferrer" className="break-all text-[var(--accent-strong)] hover:underline">{pkg.source}</a>
            : <code className="break-all text-[12.5px]">{pkg.source}</code>
          : <Input aria-label="Endereço ou comando de origem deste pacote" placeholder="Endereço ou comando de origem" value={source} onChange={(event) => setSource(event.target.value)} required maxLength={2048} />}
        <Button variant="outline" type="submit" loading={busy} disabled={!pkg.source && !source.trim()}>{pkg.source ? 'Buscar revisão nova' : 'Vincular origem e atualizar'}</Button>
        {error && <ErrorState message={error} />}
      </form>
      <details>
        <summary className="py-1 font-[475] text-[var(--accent-strong)]">Dados da revisão</summary>
        <dl className="mt-1 grid gap-2">
          {[['Importada em', formatDate(revision.createdAt)], ['Revisão completa', revision.revision], ...Object.entries(revision.provenance)].map(([key, value]) => (
            <div key={key as string}>
              <dt className="text-[var(--muted)]">{key as string}</dt>
              <dd className="break-all text-[var(--title)]">{typeof value === 'string' ? value : JSON.stringify(value)}</dd>
            </div>
          ))}
        </dl>
      </details>
    </Section>
  );
}
