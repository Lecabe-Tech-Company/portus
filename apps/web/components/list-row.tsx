'use client';

import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { Breakable } from '@/components/breakable';
import { cn } from '@/lib/utils';

/** Lista ao lado de um detalhe: ícone, nome com descrição e até duas colunas. A do meio some quando a coluna é estreita. */
export function ListRow({ icon, name, description, middle, end, selected, mono, onClick }: {
  icon: ReactNode;
  name: string;
  description: ReactNode;
  middle?: ReactNode;
  end: ReactNode;
  selected: boolean;
  mono?: boolean;
  onClick: () => void;
}) {
  return (
    <motion.li initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} className="@container">
      <button
        type="button"
        aria-current={selected ? 'true' : undefined}
        onClick={onClick}
        className="group grid min-h-14 w-full grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-4 rounded-[var(--radius-control)] px-3 py-2 text-left hover:bg-[var(--surface-hover)] focus-visible:-outline-offset-2 @md:grid-cols-[16px_minmax(0,1fr)_112px_136px] lg:aria-[current=true]:bg-[var(--selected)] lg:aria-[current=true]:text-[var(--on-selected)]"
      >
        <span className="text-[var(--muted)] lg:group-aria-[current=true]:text-[var(--on-selected)] [&_svg]:size-4" aria-hidden="true">{icon}</span>
        <span className="min-w-0">
          <span className={cn('block text-[14px] leading-5 text-[var(--title)] [overflow-wrap:anywhere] lg:group-aria-[current=true]:text-[var(--on-selected)]', mono ? 'font-mono text-[13px]' : 'font-semibold')}>{mono ? <Breakable text={name} /> : name}</span>
          <span className="line-clamp-2 text-[13px] leading-5 text-[var(--muted)] @md:line-clamp-1 lg:group-aria-[current=true]:text-[var(--on-selected)]">{description}</span>
        </span>
        <span className="tabular hidden min-w-0 truncate text-right text-[13px] text-[var(--muted)] @md:block lg:group-aria-[current=true]:text-[var(--on-selected)]">{middle}</span>
        <span className="tabular whitespace-nowrap text-right text-[13px] text-[var(--muted)] lg:group-aria-[current=true]:text-[var(--on-selected)] lg:group-aria-[current=true]:[&_span]:text-[var(--on-selected)]">{end}</span>
      </button>
    </motion.li>
  );
}
