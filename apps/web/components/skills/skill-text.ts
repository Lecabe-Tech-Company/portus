import type { SkillPackage } from '@/lib/skill-packages';

/** "revisar-pull-request" vira "Revisar pull request". O identificador original continua no detalhe. */
export function skillTitle(name: string) {
  const text = name.split('/').pop()!.replace(/[-_]+/g, ' ').trim();
  return text.charAt(0).toLocaleUpperCase('pt-BR') + text.slice(1);
}

export const isPluginPackage = (pkg: Pick<SkillPackage, 'sourceKey'>) => pkg.sourceKey.startsWith('plugin:');

export const revisionLabel = (revision: string) =>
  revision.replace(/^([a-f0-9]{12})[a-f0-9]{28}-([a-f0-9]{12})[a-f0-9]{52}/, '$1, pacote $2').replace(/^([a-f0-9]{12})[a-f0-9]{28}$/, '$1');

export const connectionsLabel = (count: number) => (count === 0 ? 'Sem conexão ainda' : count === 1 ? '1 conexão' : `${count} conexões`);

export const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim();
