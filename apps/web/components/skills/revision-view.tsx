'use client';

import { useState } from 'react';
import { MobileSectionTabs, useMobileSections } from '@/components/mobile-sections';
import { SkillPicker } from '@/components/skill-picker';
import type { PackageDetail, SkillRevision } from '@/lib/skill-packages';
import { cn } from '@/lib/utils';
import { Compatibility } from './compatibility';
import { PackageSource } from './package-source';
import { initialSelection, pathOf, type RevisionSkill } from './publication';
import { PublicationPanel } from './publication-panel';
import { RevisionFiles } from './revision-files';
import { Section } from './section';
import { SkillConnections } from './skill-connections';
import { isPluginPackage } from './skill-text';

const scroll = 'lg:min-h-0 lg:overflow-y-auto lg:pb-2 lg:pr-2 lg:[scrollbar-width:thin]';

/**
 * Pacote com várias Skills: a escolha ocupa a tela e o resto fica ao lado; no celular viram duas abas.
 * Pacote com uma só: não há o que escolher, e o espaço é do que ela faz e onde funciona.
 */
export function RevisionView({ pkg, revision, focused, reload }: { pkg: PackageDetail; revision: SkillRevision; focused?: RevisionSkill; reload: () => Promise<void> }) {
  const [ids, setIds] = useState(() => initialSelection(pkg, revision));
  const sections = useMobileSections(['skills', 'publish'] as const);
  const plugins = isPluginPackage(pkg);
  const single = revision.skills.length === 1;

  const publication = <PublicationPanel pkg={pkg} revision={revision} ids={ids} onChange={setIds} reload={reload} />;
  const connections = <SkillConnections skillIds={focused ? [focused.id] : revision.skills.map((skill) => skill.id)} />;
  const compatibility = <Compatibility revision={revision} reload={reload} />;
  const files = <RevisionFiles revision={revision} plugins={plugins} />;
  const source = <PackageSource pkg={pkg} revision={revision} />;

  if (single) {
    return (
      <div className="grid gap-8 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)] lg:gap-16 lg:px-8">
        <div className={cn('grid content-start gap-8', scroll)}>
          <WhenUsed skill={revision.skills[0]} skills={revision.skills} />
          {compatibility}
          {files}
        </div>
        <div className={cn('grid content-start gap-8', scroll)}>{publication}{connections}{source}</div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[480px] flex-1 flex-col lg:min-h-0">
      <MobileSectionTabs {...sections} labels={{ skills: `${plugins ? 'Plugins' : 'Skills'} (${ids.length}/${revision.skills.length})`, publish: 'Publicação' }} />
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(280px,340px)]">
        <SkillPicker items={revision.skills} selected={ids} onChange={setIds} legend={plugins ? 'Plugins para publicar' : 'Skills para publicar'} selectAllRevision className={sections.hiddenUnless('skills')} />
        <aside aria-label="Publicação e detalhes" className={cn('grid content-start gap-8', scroll, sections.hiddenUnless('publish'))}>
          {publication}
          {focused && <WhenUsed skill={focused} skills={revision.skills} />}
          {connections}{compatibility}{files}{source}
        </aside>
      </div>
    </div>
  );
}

function WhenUsed({ skill, skills }: { skill: RevisionSkill; skills: RevisionSkill[] }) {
  const byKey = new Map(skills.map((item) => [item.key, item]));
  return (
    <Section title="Quando entra">
      <p>{skill.explicitOnly ? 'Só quando alguém pede por ela pelo nome. O agente não a escolhe sozinho.' : 'O agente encontra e usa quando o pedido combina com a descrição, ou quando alguém pede pelo nome.'}</p>
      <p>Nome para o agente: <code className="break-all text-[12.5px] text-[var(--title)]">{skill.name}</code></p>
      {skill.dependencies.length > 0 && <p className="break-all">Também usa: {skill.dependencies.map((key) => { const found = byKey.get(key); return found ? pathOf(found) : key; }).join(', ')}</p>}
    </Section>
  );
}
