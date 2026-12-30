'use client';

import { use, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { MotionConfig } from 'motion/react';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { RevisionView } from '@/components/skills/revision-view';
import { SkillCover } from '@/components/skills/skill-cover';
import { isPluginPackage, revisionLabel, skillTitle } from '@/components/skills/skill-text';
import { SearchSelect } from '@/components/ui/search-select';
import { Skeleton } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import type { PackageDetail, SkillRevision } from '@/lib/skill-packages';

function DetailSkeleton() {
  return (
    <div role="status" aria-label="Carregando a Skill" className="flex flex-1 flex-col gap-6">
      <Skeleton className="h-40 rounded-[var(--radius-tile)]" />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] lg:gap-16 lg:px-8"><Skeleton className="h-64" /><Skeleton className="h-64" /></div>
    </div>
  );
}

/** A Skill que a pessoa abriu na vitrine, ou a única do pacote. */
const focusedSkill = (revision: SkillRevision, skillId: string | null) =>
  revision.skills.length === 1 ? revision.skills[0] : revision.skills.find((skill) => skill.id === skillId);

function coverOf(pkg: PackageDetail, revision: SkillRevision, skillId: string | null) {
  const skill = focusedSkill(revision, skillId);
  const kind = isPluginPackage(pkg) ? 'plugins' : 'Skills';
  if (!skill) return { title: skillTitle(pkg.name), meta: pkg.source ?? pkg.sourceKey, description: `Pacote com ${revision.skills.length} ${kind}. Escolha quais os agentes podem usar.` };
  return { title: skillTitle(skill.name), meta: revision.skills.length > 1 ? `Do pacote ${pkg.name}` : skill.sourcePath ?? pkg.sourceKey, description: skill.description };
}

export default function SkillPackagePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const query = useSearchParams();
  const { data: pkg, error, loading, reload } = useApi<PackageDetail>(`/skills/packages/${id}`);
  const [selected, setSelected] = useState('');
  const revision = pkg?.revisions.find((item) => item.id === (selected || query.get('revision') || pkg.publishedRevisionId)) ?? pkg?.revisions[0];
  const skillId = query.get('skill');

  return (
    <MotionConfig reducedMotion="user">
      <PageHeader title={<span className="sr-only">{pkg?.name ?? 'Skill'}</span>} back={{ label: 'Todas as Skills', href: '/skills' }}>
        {pkg && revision && (
          <SearchSelect aria-label="Revisão" value={revision.id} onValueChange={setSelected} className="h-8 max-w-[320px] text-[13px] max-lg:h-10 max-sm:max-w-[180px]">
            {pkg.revisions.map((item) => <option key={item.id} value={item.id}>Revisão {revisionLabel(item.revision)}{item.id === pkg.publishedRevisionId ? ', em uso' : ''}</option>)}
          </SearchSelect>
        )}
      </PageHeader>
      {error && <ErrorState message={error} onRetry={() => void reload()} />}
      {loading && !pkg && <DetailSkeleton />}
      {pkg && revision && (
        <div className="flex flex-1 flex-col gap-6 lg:min-h-0">
          <SkillCover {...coverOf(pkg, revision, skillId)} />
          <RevisionView key={`${revision.id}:${pkg.publicationVersion}`} pkg={pkg} revision={revision} focused={focusedSkill(revision, skillId)} reload={reload} />
        </div>
      )}
    </MotionConfig>
  );
}
