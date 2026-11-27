import { cn } from '@/lib/utils';

/** Caixa com hairline e cantos de 12px: a unidade de conteúdo do app. */
export function Panel({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-white', className)} {...props} />;
}

export function PanelHead({ title, description, children, className }: { title: React.ReactNode; description?: React.ReactNode; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-3.5', className)}>
      <div className="min-w-0">
        <h2 className="text-[14.5px] font-semibold text-[var(--title)]">{title}</h2>
        {description && <p className="mt-0.5 text-[12.5px] leading-5 text-[var(--muted)]">{description}</p>}
      </div>
      {children && <div className="flex items-center gap-2">{children}</div>}
    </div>
  );
}

export function Stat({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone?: 'danger' | 'positive' }) {
  return (
    <div className="px-5 py-4">
      <p className="text-[12px] text-[var(--muted)]">{label}</p>
      <p
        className={cn(
          'tabular mt-1 text-[24px] font-semibold leading-8 tracking-[-0.02em] text-[var(--title)]',
          tone === 'danger' && 'text-[var(--danger)]',
          tone === 'positive' && 'text-[var(--positive)]',
        )}
      >
        {value}
      </p>
      {hint && <p className="mt-0.5 text-[12px] text-[var(--placeholder)]">{hint}</p>}
    </div>
  );
}
