'use client';

import { useMemo } from 'react';
import type { SkillOption } from '@/components/skill-picker';
import { useApi } from '@/lib/hooks';
import type { SkillPackage } from '@/lib/skill-packages';
import type { Grant } from '@/lib/types';
import { plain, skillTitle } from './skill-text';

export interface ShelfSkill {
  id: string;
  packageId: string;
  title: string;
  description: string;
  packageName: string;
  plugin: boolean;
  /** Nomes das conexões que já podem usar a Skill. */
  connections: string[];
}

const isActive = (grant: Grant) => !grant.revokedAt && (!grant.expiresAt || Date.parse(grant.expiresAt) > Date.now());

/** Nomes das conexões ativas por Skill. O(total de liberações). */
export function connectionsBySkill(grants: Grant[] = []) {
  const map = new Map<string, { id: string; name: string }[]>();
  for (const grant of grants.filter(isActive)) {
    for (const skillId of grant.skillIds ?? []) map.set(skillId, [...(map.get(skillId) ?? []), { id: grant.id, name: grant.name }]);
  }
  return map;
}

/** O que está publicado e o que falta publicar. As mais liberadas vêm primeiro: o servidor não registra o uso de cada Skill. */
export function useShelf(query: string) {
  const packages = useApi<SkillPackage[]>('/skills/packages');
  const published = useApi<(SkillOption & { packageId: string })[]>('/grants/skills');
  const grants = useApi<Grant[]>('/grants');

  const all = useMemo<ShelfSkill[]>(() => {
    const connections = connectionsBySkill(grants.data);
    return (published.data ?? [])
      .map((skill) => ({
        id: skill.id,
        packageId: skill.packageId,
        title: skillTitle(skill.name),
        description: skill.description,
        // Pacote de uma Skill só costuma ter o nome dela: repetir não ajuda.
        packageName: skill.packageName === skill.name ? '' : skill.packageName ?? '',
        plugin: Boolean(skill.plugin?.length),
        connections: (connections.get(skill.id) ?? []).map((grant) => grant.name),
      }))
      .sort((a, b) => b.connections.length - a.connections.length || a.title.localeCompare(b.title, 'pt-BR'));
  }, [published.data, grants.data]);

  const term = plain(query);
  const matches = (...texts: string[]) => !term || plain(texts.join(' ')).includes(term);
  const pending = (packages.data ?? []).filter((pkg) => !pkg.publishedRevisionId);
  return {
    skills: all.filter((skill) => matches(skill.title, skill.description, skill.packageName)),
    pending: pending.filter((pkg) => matches(pkg.name, pkg.sourceKey)),
    isEmpty: packages.data?.length === 0,
    loading: !packages.data || !published.data || (!grants.data && !grants.error),
    error: packages.error ?? published.error,
    reload: () => { void packages.reload(); void published.reload(); void grants.reload(); },
  };
}
