'use client';

import { useMemo, useState } from 'react';
import { AccessChecklist } from '@/components/access-checklist';
import { ErrorState } from '@/components/empty-state';
import { SearchField } from '@/components/ui/search-field';
import { SkeletonRows } from '@/components/ui/skeleton';
import type { SkillOption } from '@/components/skill-picker';
import { SKILL_WORDS, type AccessItem } from '@/lib/grant-access';
import { useApi } from '@/lib/hooks';

/** Agrupa por pacote só quando o pacote tem mais de uma Skill. Nomes repetidos levam a pasta de origem. O(n). */
function toItems(skills: SkillOption[]): AccessItem[] {
  const count = new Map<string, number>();
  const add = (key: string) => count.set(key, (count.get(key) ?? 0) + 1);
  for (const skill of skills) { add(`pacote:${skill.packageId}`); add(`nome:${skill.name}`); }
  const paths = new Map(skills.map((s) => [`${s.packageId ?? ''}/${s.key ?? s.slug}`, s.sourcePath]));
  return skills.map((skill) => {
    const repeated = count.get(`nome:${skill.name}`)! > 1 && skill.sourcePath;
    const needs = skill.dependencies.map((key) => (key.includes('@') ? paths.get(`${skill.packageId ?? ''}/${key}`) ?? key : key));
    return {
      id: skill.id,
      name: skill.name,
      label: repeated ? `${skill.name} (${skill.sourcePath})` : undefined,
      description: [repeated && skill.sourcePath, skill.description, needs.length > 0 && `Também requer: ${needs.join(', ')}`].filter(Boolean).join(' · '),
      group: skill.packageId && count.get(`pacote:${skill.packageId}`)! > 1 ? skill.packageName : undefined,
      note: skill.plugin?.length ? 'plugin' : undefined,
    };
  });
}

export function SkillAccessList({ selected, onChange }: { selected: string[]; onChange: (ids: string[], text: string) => void }) {
  const skills = useApi<SkillOption[]>('/grants/skills');
  const [query, setQuery] = useState('');
  const items = useMemo(() => toItems(skills.data ?? []), [skills.data]);
  const allowed = useMemo(() => new Set(selected), [selected]);

  if (skills.error) return <ErrorState message={skills.error} onRetry={skills.reload} />;
  if (!skills.data) return <SkeletonRows count={4} rowHeight={48} />;
  if (!items.length) return <p className="border-t border-[var(--selected)] py-4 text-[13px] text-[var(--muted)]">Nenhuma Skill publicada ainda.</p>;
  return (
    <AccessChecklist items={items} allowed={allowed} onChange={onChange} words={SKILL_WORDS} query={query}
      heading={items.length > 6 && <SearchField label="Buscar Skill" value={query} onChange={setQuery} className="w-full" />} />
  );
}
