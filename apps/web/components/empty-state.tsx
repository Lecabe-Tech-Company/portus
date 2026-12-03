import { LucideIcon } from 'lucide-react';
import { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Vazio inicial oferece ação possível; sem correspondências oferece limpar filtros. */
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('grid min-h-36 place-items-center px-4 py-6 text-center sm:min-h-48 sm:px-6 sm:py-10', className)}>
      <div className="max-w-sm">
        <span className="mx-auto mb-4 grid h-11 w-11 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface-warm)] text-[var(--title)]">
          <Icon className="h-5 w-5" aria-hidden="true" strokeWidth={1.75} />
        </span>
        <p className="text-[15px] font-semibold text-[var(--title)]">{title}</p>
        {description && <p className="mt-1.5 text-[14px] leading-5 text-[var(--muted)]">{description}</p>}
        {action && <div className="mt-5 flex justify-center gap-3">{action}</div>}
      </div>
    </div>
  );
}

/** Erro com ação de tentar novamente, distinguível de "zero". */
export function ErrorState({ message, onRetry, className }: { message: string; onRetry?: () => void; className?: string }) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 border-l-2 border-[var(--danger)] py-2 pl-3 text-[13px] text-[var(--danger)]',
        className,
      )}
    >
      <p className="min-w-0 [overflow-wrap:anywhere]">{message}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-7 items-center rounded-full border border-[var(--border)] px-3 text-[12px] font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]"
        >
          Tentar novamente
        </button>
      )}
    </div>
  );
}
