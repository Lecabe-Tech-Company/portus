import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Bloco do detalhe: título curto e conteúdo abertos na página. */
export function Section({ title, className, children }: { title: string; className?: string; children: ReactNode }) {
  return (
    <section className={cn('grid gap-2 text-[13px] leading-5', className)}>
      <h3 className="text-[16px] font-semibold leading-6 text-[var(--title)]">{title}</h3>
      {children}
    </section>
  );
}
