import { cn } from '@/lib/utils';

/** Placeholder com a mesma geometria do conteúdo final. */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn('animate-pulse rounded-[var(--radius-control)] bg-[#e9edf1]', className)}
      {...props}
    />
  );
}
