'use client';

import { useState } from 'react';
import Link from 'next/link';
import { toast } from 'react-toastify';
import { ErrorState } from '@/components/empty-state';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ApiError, api, errorMessage } from '@/lib/api';
import type { PackageDetail, SkillRevision } from '@/lib/skill-packages';
import { pathOf, reviewSelection } from './publication';
import { Section } from './section';
import { isPluginPackage } from './skill-text';

/** Publica a seleção. Avisos aparecem antes do botão, cada um com a ação que resolve. */
export function PublicationPanel({ pkg, revision, ids, onChange, reload }: {
  pkg: PackageDetail;
  revision: SkillRevision;
  ids: string[];
  onChange: (ids: string[]) => void;
  reload: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(false);
  const plugins = isPluginPackage(pkg);
  const { skills, artifacts } = revision;
  const { broken, unresolved, missing } = reviewSelection(skills, ids);
  const byKey = new Map(skills.map((skill) => [skill.key, skill]));
  const live = pkg.publishedRevisionId === revision.id;
  const changed = !live || ids.length !== revision.selectedSkillIds.length || ids.some((id) => !revision.selectedSkillIds.includes(id));

  async function publish() {
    setBusy(true); setError(''); setConflict(false);
    try {
      await api.post(`/skills/packages/${pkg.id}/publish`, { revisionId: revision.id, skillIds: ids, expectedRevisionId: pkg.publishedRevisionId, expectedPublicationVersion: pkg.publicationVersion });
      await reload();
      toast.success('Seleção publicada. Libere o acesso em Conexões.');
    } catch (cause) {
      setError(errorMessage(cause));
      setConflict(cause instanceof ApiError && cause.status === 409);
    } finally { setBusy(false); }
  }

  return (
    <Section title="Publicação">
      <StatusBadge {...(live ? { tone: 'positive', label: 'Esta revisão está em uso' } : pkg.publishedRevisionId ? { tone: 'neutral', label: 'Outra revisão está em uso' } : { tone: 'warning', label: 'Falta publicar' })} />
      {skills.length > 1 && <p className="font-[475] text-[var(--title)]">{ids.length} de {skills.length} {plugins ? 'plugins selecionados' : 'Skills selecionadas'}</p>}
      <p className="text-[var(--muted)]">{plugins ? 'O agente usa import_plugin para preparar a instalação no cliente.' : artifacts.some((item) => item.requiresInstaller) ? 'Este pacote roda um instalador no projeto antes do primeiro uso.' : 'Pode ser usada sem instalador.'}</p>
      {new Set(skills.map((skill) => skill.name)).size < skills.length && (
        <p className="text-[var(--warning)]">Há Skills com o mesmo nome em pastas diferentes. Confira o caminho antes de publicar.</p>
      )}
      {artifacts.some((item) => item.skillKeys.length > 1) && <p>Para o agente baixar o pacote inteiro, publique e libere na conexão todas as Skills que constam nele.</p>}
      {unresolved.length > 0 && (
        <div className="grid justify-items-start gap-2">
          <p>Estes atalhos apontam para uma Skill ausente ou com mais de uma origem possível. Remova os atalhos da seleção e marque direto as Skills que deseja usar.</p>
          <ul className="list-disc break-all pl-5">{unresolved.map((skill) => <li key={skill.id}>{pathOf(skill)} → {skill.dependencies.filter((key) => broken.has(key)).map((key) => byKey.get(key)?.sourcePath ?? key).join(', ')}</li>)}</ul>
          <Button type="button" variant="outline" className="h-auto min-h-8 whitespace-normal py-1" onClick={() => { const drop = new Set(unresolved.map((skill) => skill.id)); onChange(ids.filter((id) => !drop.has(id))); }}>Remover esses atalhos da seleção</Button>
        </div>
      )}
      {missing.length > 0 && (
        <div className="grid justify-items-start gap-2">
          <p className="break-all">Esta seleção também requer {missing.map(pathOf).join(', ')}.</p>
          <Button type="button" variant="outline" onClick={() => onChange([...ids, ...missing.map((skill) => skill.id)])}>Incluir dependências</Button>
        </div>
      )}
      {error && <ErrorState message={error} />}
      {conflict && <Button variant="outline" className="justify-self-start" onClick={() => void reload()}>Recarregar seleção publicada</Button>}
      <Button className="mt-1" size="lg" loading={busy} disabled={!ids.length || !changed || conflict || unresolved.length > 0 || missing.length > 0} onClick={() => void publish()}>{changed ? 'Publicar seleção' : 'Seleção já publicada'}</Button>
      <Link href="/credentials" className="justify-self-center text-[var(--accent-strong)] hover:underline">Liberar em uma conexão</Link>
    </Section>
  );
}
