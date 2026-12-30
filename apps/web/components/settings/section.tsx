import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Capítulo da página: o alvo do índice. */
export function Chapter({ id, title, children, className }: { id: string; title: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} aria-labelledby={`${id}-titulo`} className={cn('pb-10', className)}>
      <h2 id={`${id}-titulo`} className="pb-4 text-[28px] leading-9 text-[var(--title)] lg:text-[40px] lg:leading-[48px]">{title}</h2>
      {children}
    </section>
  );
}

/** Um ajuste: nome e explicação de um lado, ação do outro, e o formulário embaixo quando abre. */
export function Setting({ id, title, status, description, action, children }: {
  id?: string;
  title: string;
  /** Estado em ícone e texto, ao lado do nome. */
  status?: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div id={id} tabIndex={id ? -1 : undefined} className="border-t border-[var(--border)] py-6 focus-visible:shadow-none focus-visible:outline-none">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-[1_1_16rem]">
          <h3 className="display flex flex-wrap items-center gap-x-3 text-[16px] leading-6 text-[var(--title)]">{title}{status}</h3>
          {description && <p className="mt-1 max-w-[64ch] text-[13px] leading-5 text-[var(--muted)] [overflow-wrap:anywhere]">{description}</p>}
        </div>
        {action}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}

/** Campos de um ajuste: dois por linha quando cabem. */
export const fieldsGrid = 'grid items-start gap-4 sm:grid-cols-2';
