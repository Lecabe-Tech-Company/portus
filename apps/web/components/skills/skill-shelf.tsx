'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { LoadMore } from '@/components/ui/load-more';
import { StatusBadge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import type { SkillPackage } from '@/lib/skill-packages';
import { useInfinite } from '@/lib/use-infinite';
import { cn } from '@/lib/utils';
import { connectionsLabel, isPluginPackage, skillTitle } from './skill-text';
import { TILE_STYLE, tileSize, type TileSize } from './tile-layout';
import type { ShelfSkill } from './use-shelf';

const grid = 'grid grid-cols-2 gap-3 lg:grid-cols-12 lg:gap-4 auto-rows-[minmax(144px,auto)]';
const tile = 'group @container relative flex min-w-0 flex-col items-start overflow-hidden rounded-[var(--radius-tile)] p-4 text-left text-[14px] leading-5 lg:p-6';

/** Vitrine: as Skills mais liberadas ganham as peças maiores. */
export function SkillShelf({ skills, resetKey }: { skills: ShelfSkill[]; resetKey: string }) {
  const { visible, hasMore, showMore, endRef } = useInfinite(skills, { size: 32, resetKey });
  // Poucas peças dividem a altura da janela; muitas têm altura própria e rolam.
  const fills = skills.length <= 8;
  return (
    <>
      <ul aria-label="Skills publicadas" className={cn(grid, fills && 'flex-1 lg:auto-rows-[minmax(168px,1fr)]')}>
        <AnimatePresence initial={false} mode="popLayout">
          {visible.map((skill, i) => {
            const size = tileSize(i, skills.length);
            return (
              <motion.li key={skill.id} layout="position" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ duration: 0.2, delay: Math.min(i, 8) * 0.02 }}
                className={cn('col-span-2 flex min-w-0', TILE_STYLE[size].grid, 'p-0!')}>
                <SkillTile skill={skill} size={size} />
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ul>
      {hasMore && <LoadMore ref={endRef} onClick={showMore} />}
    </>
  );
}

function SkillTile({ skill, size }: { skill: ShelfSkill; size: TileSize }) {
  const style = TILE_STYLE[size];
  const small = size === 'mini' || size === 'equal';
  return (
    <Link href={`/skills/${skill.packageId}?skill=${skill.id}`} style={{ background: style.background }}
      className={cn(tile, style.grid, 'w-full hover:-translate-y-0.5', style.dark ? 'text-[#F6F3EE]' : 'text-[var(--graphite)]')}>
      <strong className={cn('display block w-full text-balance break-words', style.title)}>{skill.title}</strong>
      {size !== 'mini' && <span className={cn('mt-2 max-w-[56ch]', small ? 'line-clamp-2 text-[13px] max-lg:hidden' : 'line-clamp-3', size === 'large' && 'lg:text-[16px] lg:leading-6')}>{skill.description}</span>}
      {size === 'large' && skill.connections.length > 0 && <ConnectionLines names={skill.connections} />}
      <span className={cn('flex w-full items-end justify-between gap-2 pt-4 text-[13px]', (size !== 'large' || !skill.connections.length) && 'mt-auto')}>
        <span className="shrink-0">{connectionsLabel(skill.connections.length)}</span>
        {!small && <span className="min-w-0 truncate">{skill.plugin ? 'plugin' : skill.packageName}</span>}
      </span>
    </Link>
  );
}

/** Na peça maior cabe dizer quem já usa. */
function ConnectionLines({ names }: { names: string[] }) {
  return (
    <span className="mt-auto grid w-full pt-6 max-lg:hidden">
      {names.slice(0, 3).map((name) => <span key={name} className="truncate border-t border-[var(--graphite)]/20 py-2">{name}</span>)}
    </span>
  );
}

/** Pacotes trazidos que ainda não valem para nenhum agente. */
export function PendingPackages({ packages }: { packages: SkillPackage[] }) {
  return (
    <section aria-labelledby="pending-packages" className="shrink-0">
      <h2 id="pending-packages" className="mb-2 text-[14px] text-[var(--title)]">Falta publicar</h2>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(280px,100%),1fr))] gap-2">
        {packages.map((pkg) => (
          <li key={pkg.id}>
            <Link href={`/skills/${pkg.id}`} className="flex h-full items-center gap-3 rounded-[var(--radius-card)] bg-[var(--tile)] px-4 py-3 text-[13px] hover:bg-[var(--surface-hover)]">
              <span className="min-w-0 flex-1">
                <strong className="block truncate font-semibold text-[var(--title)]">{skillTitle(pkg.name)}</strong>
                <span className="block text-[var(--muted)]">{isPluginPackage(pkg) ? 'Escolha os plugins e publique' : 'Escolha as Skills e publique'}</span>
              </span>
              <StatusBadge tone="warning" label="Em revisão" />
              <ArrowRight className="size-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ShelfSkeleton() {
  return (
    <div role="status" aria-label="Carregando Skills" className={cn(grid, 'flex-1 lg:auto-rows-[minmax(168px,1fr)]')}>
      {(['large', 'wide', 'medium', 'mini'] as const).map((size) => <Skeleton key={size} className={cn('col-span-2 h-full rounded-[var(--radius-tile)]', TILE_STYLE[size].grid)} />)}
    </div>
  );
}

const EXAMPLES: { title: string; text?: string; size: TileSize }[] = [
  { title: 'Fechar o mês', text: 'Confere contas a receber e a pagar e aponta o que falta.', size: 'wide' },
  { title: 'Responder cliente', size: 'medium' },
  { title: 'Resumir reunião', size: 'mini' },
];

/** Antes da primeira importação: o convite no lugar da peça maior e exemplos marcados como exemplo. */
export function FirstSkill({ action }: { action: React.ReactNode }) {
  return (
    <div className={cn(grid, 'flex-1 lg:auto-rows-[minmax(168px,1fr)]')}>
      <div className={cn(tile, TILE_STYLE.large.grid, 'col-span-2 gap-4 text-[var(--graphite)] max-lg:min-h-64')} style={{ background: TILE_STYLE.large.background }}>
        <h2 className={TILE_STYLE.large.title}>Traga a primeira Skill</h2>
        <p className="max-w-[48ch] flex-1 text-[16px] leading-6">Uma Skill ensina o agente a fazer um trabalho do jeito da sua empresa. Ela vem de um repositório no GitHub ou de um comando de instalação.</p>
        {action}
      </div>
      {EXAMPLES.map((example) => (
        <div key={example.title} className={cn(tile, TILE_STYLE[example.size].grid, 'col-span-2 border-2 border-dashed border-[var(--border-strong)] text-[var(--muted)]')}>
          <strong className={cn('display block w-full break-words', TILE_STYLE[example.size].title)}>{example.title}</strong>
          {example.text && <span className="mt-2">{example.text}</span>}
          <span className="mt-auto pt-4 text-[13px]">exemplo</span>
        </div>
      ))}
    </div>
  );
}
