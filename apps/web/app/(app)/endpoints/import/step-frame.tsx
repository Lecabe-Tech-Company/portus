import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { motion } from 'motion/react';
import { cn } from '@/lib/utils';

export const STAGES = ['source', 'items', 'instances', 'access'] as const;
export type Stage = (typeof STAGES)[number];

/** Trilha das quatro etapas. Uma etapa feita só volta quando ainda dá para mudar o que ela decidiu. */
export function Steps({ stage, texts, canReturn, onReturn }: { stage: Stage; texts: Record<Stage, string>; canReturn: boolean; onReturn: () => void }) {
  const at = STAGES.indexOf(stage);
  const labels: Record<Stage, string> = { source: 'API', items: 'Endpoints', instances: 'Instâncias', access: 'Acesso' };
  return (
    <ol aria-label="Etapas da importação" className="grid shrink-0 grid-cols-4 pb-6 max-lg:pb-4">
      {STAGES.map((id, index) => {
        const done = index < at;
        const current = index === at;
        const back = canReturn && id === 'source' && done;
        const mark = (
          <>
            <span className="flex items-center gap-2 pr-2" aria-hidden="true">
              <span className={cn('grid size-8 shrink-0 place-items-center rounded-[var(--radius-control)] text-[12px] font-semibold', current ? 'bg-[var(--accent)] text-[var(--on-accent)]' : done ? 'bg-[var(--positive-soft)] text-[var(--positive)]' : 'bg-[var(--surface-muted)] text-[var(--title)]')}>
                {done ? <Check className="size-4" /> : index + 1}
              </span>
              <span className={cn('h-0.5 flex-1', done ? 'bg-[var(--accent)]' : 'bg-[var(--border)]')} />
            </span>
            <strong className={cn('mt-2 block text-[13px] leading-5 text-[var(--title)]', !current && 'max-sm:sr-only')}>{labels[id]}</strong>
            <span className="line-clamp-1 pr-4 text-[13px] leading-5 text-[var(--muted)] max-lg:hidden">{texts[id]}</span>
          </>
        );
        return (
          <li key={id} aria-current={current ? 'step' : undefined}>
            {back ? <button type="button" onClick={onReturn} aria-label="Voltar e escolher outra API" className="w-full rounded-[var(--radius-control)] text-left">{mark}</button> : mark}
          </li>
        );
      })}
    </ol>
  );
}

/** Corpo de uma etapa: o conteúdo rola e a ação fica sempre à vista embaixo. */
export function StepFrame({ title, lead, mark, footer, children, className }: { title: string; lead: ReactNode; mark?: ReactNode; footer?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <motion.section aria-labelledby="import-step" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2, ease: 'easeOut' }} className="flex min-h-0 flex-1 flex-col">
      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pb-4 [scrollbar-width:thin]">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 max-w-[72ch]">
            <h2 id="import-step" className="text-[28px] leading-9 text-[var(--title)] [overflow-wrap:anywhere] max-sm:text-[24px] max-sm:leading-8">{title}</h2>
            <p className="mt-1 text-[14px] leading-5">{lead}</p>
          </div>
          {mark}
        </div>
        <div className={cn('mt-4', className)}>{children}</div>
      </div>
      {footer && <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-[var(--border)] pt-4">{footer}</div>}
    </motion.section>
  );
}
