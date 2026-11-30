import * as React from 'react';
import { cn } from '@/lib/utils';

/**
 * Container plano para DataTables: apenas linha superior e inferior, sem caixa pesada.
 * Mantém scroll horizontal limpo quando há muitas colunas.
 */
export function DataTableSection({
  toolbar,
  children,
  footer,
  className,
}: {
  toolbar?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('w-full', className)}>
      {toolbar && <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">{toolbar}</div>}
      <div className="border-y border-[var(--border)] bg-[var(--surface)]/75">{children}</div>
      {footer && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[var(--muted)]">{footer}</div>}
    </section>
  );
}
