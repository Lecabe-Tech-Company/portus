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
        golden: 'bg-[#F4B13B] text-[#0F3D3A]',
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

/** Ponto + rótulo por extenso: estado legível sem depender de cor. */
export function StatusBadge({ tone = 'neutral', label, className }: { tone?: StatusTone; label: string; className?: string }) {
  return (
    <Badge variant={tone} className={className}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </Badge>
  );
}
