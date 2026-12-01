import { cn } from '@/lib/utils';

/**
 * Seção plana anti-card: usa apenas hairlines superior/inferior para estruturar conteúdo
 * aproveitando 100% da largura da tela sem encaixotar elementos.
 */
export function Panel({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <section className={cn('border-t border-[var(--border)] bg-transparent', className)} {...props} />;
}

export function PanelHead({
  title,
  description,
  children,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] py-3.5', className)}>
      <div className="min-w-0">
        <h2 className="text-base leading-6 font-semibold text-[var(--title)]">{title}</h2>
        {description && <p className="mt-1 max-w-[68ch] text-sm leading-5 text-[var(--muted)]">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: 'danger' | 'positive';
}) {
  return (
    <div className="py-3.5 pr-4">
      <p className="text-xs font-medium text-[var(--muted)]">{label}</p>
      <p
        className={cn(
          'tabular mt-1 text-[22px] font-semibold leading-7 tracking-[-0.02em] text-[var(--title)]',
          tone === 'danger' && 'text-[var(--danger)]',
          tone === 'positive' && 'text-[var(--positive)]',
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 text-[12px] text-[var(--muted)]">{hint}</p>}
    </div>
  );
}
