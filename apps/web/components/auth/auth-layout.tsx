import { Logo } from '@/components/brand';

export function AuthLayout({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  return (
    <main className="grid min-h-dvh place-items-center bg-[var(--background)] px-4 py-8">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center"><Logo /></div>
        <section aria-labelledby="auth-title" className="rounded-[var(--radius-modal)] border border-[var(--border)] bg-[var(--surface)] px-5 py-7 sm:p-8">
          <h1 id="auth-title" className="text-balance text-[clamp(1.5rem,4vw,1.75rem)] font-semibold leading-tight tracking-[-0.03em] text-[var(--title)]">{title}</h1>
          {description && <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{description}</p>}
          <div className="mt-6">{children}</div>
          {footer && <div className="mt-6 border-t border-[var(--border)] pt-4 text-center text-sm text-[var(--muted)]">{footer}</div>}
        </section>
      </div>
    </main>
  );
}
