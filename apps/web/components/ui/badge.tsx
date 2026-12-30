import { Check, Circle, CircleAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

/** Badge discreta: texto pequeno, fundo suave, sem borda. A cor só reforça o rótulo. */
export const badgeVariants = cva(
  'inline-flex h-5 items-center gap-1 whitespace-nowrap rounded-md px-2 text-[11px] font-medium leading-none',
  {
    variants: {
      variant: {
        default: 'bg-[var(--surface-warm)] text-[var(--title)]',
        info: 'bg-[var(--info-soft)] text-[var(--info)]',
        highlight: 'bg-[var(--supporting)] text-[var(--on-supporting)]',
        secondary: 'bg-[var(--surface-muted)] text-[var(--muted)]',
        neutral: 'bg-[var(--surface-muted)] text-[var(--muted)]',
        outline: 'border border-[var(--border)] text-[var(--text)]',
        positive: 'bg-[var(--positive-soft)] text-[var(--positive)]',
        warning: 'bg-[var(--warning-soft)] text-[var(--warning)]',
        destructive: 'bg-[var(--danger-soft)] text-[var(--danger)]',
      },
    },
    defaultVariants: { variant: 'default' },
  },
);

export type StatusTone = NonNullable<VariantProps<typeof badgeVariants>['variant']>;

export function Badge({
  className,
  variant,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

const STATUS_ICON: Partial<Record<StatusTone, LucideIcon>> = { positive: Check, warning: TriangleAlert, destructive: CircleAlert };
const STATUS_COLOR: Partial<Record<StatusTone, string>> = {
  positive: 'text-[var(--positive)]',
  warning: 'text-[var(--warning)]',
  destructive: 'text-[var(--danger)]',
};

/** Estado discreto: ícone e texto, sem fundo. A cor só reforça o rótulo. */
export function StatusBadge({ tone = 'neutral', label, compact, className }: { tone?: StatusTone; label: string; compact?: boolean; className?: string }) {
  const Icon = STATUS_ICON[tone] ?? Circle;
  return (
    <span title={compact ? label : undefined} className={cn('inline-flex min-h-5 items-center gap-1 whitespace-nowrap text-[13px] font-[475] leading-5', STATUS_COLOR[tone] ?? 'text-[var(--muted)]', className)}>
      <Icon className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
      {compact ? <span className="sr-only">{label}</span> : label}
    </span>
  );
}
