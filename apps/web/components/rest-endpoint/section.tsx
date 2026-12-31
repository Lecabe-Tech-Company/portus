import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Bloco de uma aba do formulário: título, uma frase e as ações ao lado, sem caixa. */
export function FormSection({ title, description, actions, children, className }: { title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('min-w-0', className)}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 max-w-[72ch]">
          <h2 className="text-[16px] leading-6 text-[var(--title)]">{title}</h2>
          {description && <p className="text-[13px] leading-5 text-[var(--muted)]">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}
