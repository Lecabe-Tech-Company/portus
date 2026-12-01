import { cn } from '@/lib/utils';

/** Placeholder com a mesma geometria do conteúdo final. */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn('motion-safe:animate-pulse rounded-[var(--radius-control)] bg-[var(--surface-muted)]', className)}
      {...props}
    />
  );
}
