import { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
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
        <span className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl bg-[var(--tile)] text-[var(--title)]">
          <Icon className="size-6" aria-hidden="true" strokeWidth={1.75} />
        </span>
        <p className="display text-[18px] leading-6 text-[var(--title)]">{title}</p>
        {description && <p className="mt-2 text-[14px] leading-5 text-[var(--muted)]">{description}</p>}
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
        'flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] bg-[var(--danger-soft)] px-4 py-3 text-[13px] text-[var(--danger)]',
        className,
      )}
    >
      <p className="min-w-0 [overflow-wrap:anywhere]">{message}</p>
      {onRetry && (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>Tentar novamente</Button>
      )}
    </div>
  );
}
