import type { PackageDetail, SkillRevision } from '@/lib/skill-packages';

export type RevisionSkill = SkillRevision['skills'][number];

/**
 * Chaves de Skills que não podem funcionar: dependem, direta ou indiretamente, de uma que não veio no pacote.
 * Percorre cada dependência uma vez: O(Skills + dependências).
 */
export function brokenKeys(skills: RevisionSkill[]): Set<string> {
  const known = new Set(skills.map((skill) => skill.key));
  const dependents = new Map<string, string[]>();
  for (const { key, dependencies } of skills) {
    for (const dependency of dependencies) dependents.set(dependency, [...(dependents.get(dependency) ?? []), key]);
  }
  const queue = [...dependents.keys()].filter((key) => !known.has(key));
  const broken = new Set(queue);
  for (let key = queue.pop(); key !== undefined; key = queue.pop()) {
    for (const dependent of dependents.get(key) ?? []) {
      if (broken.has(dependent)) continue;
      broken.add(dependent);
      queue.push(dependent);
    }
  }
  return broken;
}

/** Seleção de partida: a publicada nesta revisão, a da revisão em uso, ou a única Skill que existe. */
export function initialSelection(pkg: PackageDetail, revision: SkillRevision): string[] {
  if (revision.publishedAt) return revision.selectedSkillIds;
  const inUse = new Set(pkg.revisions.find((item) => item.id === pkg.publishedRevisionId)?.selectedSkillIds);
  const kept = revision.skills.filter((skill) => inUse.has(skill.id)).map((skill) => skill.id);
  return !kept.length && revision.skills.length === 1 ? [revision.skills[0].id] : kept;
}

/** O que impede publicar a seleção: atalhos quebrados e dependências que ficaram de fora. */
export function reviewSelection(skills: RevisionSkill[], ids: string[]) {
  const chosen = new Set(ids);
  const selected = skills.filter((skill) => chosen.has(skill.id));
  const broken = brokenKeys(skills);
  const required = new Set(selected.flatMap((skill) => skill.dependencies));
  return {
    broken,
    unresolved: selected.filter((skill) => broken.has(skill.key)),
    missing: skills.filter((skill) => required.has(skill.key) && !chosen.has(skill.id) && !broken.has(skill.key)),
  };
}

export const pathOf = (skill: RevisionSkill) => skill.sourcePath ?? skill.name;
