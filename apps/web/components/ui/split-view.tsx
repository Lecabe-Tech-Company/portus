'use client';

import type { ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { cn } from '@/lib/utils';

/**
 * Lista ao lado do detalhe. No computador os dois cabem na janela e só a lista rola.
 * No celular são duas telas: escolher abre o detalhe, voltar mostra a lista.
 */
export function SplitView({ list, detail, detailKey, detailOpen, onBack, backLabel = 'Voltar à lista', className }: {
  list: ReactNode;
  detail: ReactNode;
  /** Muda quando o item escolhido muda, para o detalhe entrar com animação. */
  detailKey: string;
  detailOpen: boolean;
  onBack: () => void;
  backLabel?: string;
  className?: string;
}) {
  return (
    <div className={cn('grid min-h-0 flex-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)]', className)}>
      <div className={cn('flex min-h-0 min-w-0 flex-col', detailOpen && 'max-lg:hidden')}>{list}</div>
      <section aria-label="Detalhe" className={cn('min-h-0 min-w-0 overflow-y-auto rounded-[var(--radius-tile)] bg-[var(--tile)] p-6 [scrollbar-width:thin] max-lg:-mx-4 max-lg:rounded-none max-lg:bg-transparent max-lg:px-4 max-lg:pt-0 sm:max-lg:-mx-6 sm:max-lg:px-6', !detailOpen && 'max-lg:hidden')}>
        <button type="button" onClick={onBack} className="-ml-1 mb-2 inline-flex h-10 items-center gap-1 rounded-[var(--radius-control)] pr-2 text-[13px] font-[475] text-[var(--accent-strong)] lg:hidden">
          <ChevronLeft className="size-4" aria-hidden="true" /> {backLabel}
        </button>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={detailKey} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18, ease: 'easeOut' }}>
            {detail}
          </motion.div>
        </AnimatePresence>
      </section>
    </div>
  );
}
