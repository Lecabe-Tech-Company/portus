import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Fragment, ReactNode } from 'react';
import { Button } from '@/components/ui/button';

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

/**
 * Cabeçalho de página limpo: breadcrumb opcional, título à esquerda, ações à direita.
 */
export function PageHeader({
  title,
  description,
  action,
  back,
  breadcrumbs,
  eyebrow,
  titleId,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: { label: string; href: string };
  back?: { label: string; href: string };
  breadcrumbs?: BreadcrumbItem[];
  eyebrow?: string;
  titleId?: string;
  children?: ReactNode;
}) {
  return (
    <header className="mb-4 flex shrink-0 flex-wrap items-end justify-between gap-2 border-b border-[var(--border)] pb-3">
      {/* UX-01: ações ao lado do título quando cabem; senão descem para a linha de baixo. */}
      <div className="min-w-0 flex-[1_1_14rem] lg:flex-[1_1_21rem]">
        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav aria-label="Navegação estrutural" className="mb-1.5 flex flex-wrap items-center gap-1 text-[12px] text-[var(--muted)]">
            {breadcrumbs.map((b, idx) => (
              <Fragment key={`${b.label}-${idx}`}>
                {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-[var(--placeholder)]" aria-hidden="true" />}
                {b.href ? (
                  <Link
                    href={b.href}
                    className="rounded-sm transition-colors hover:text-[var(--title)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                  >
                    {b.label}
                  </Link>
                ) : (
                  <span aria-current={idx === breadcrumbs.length - 1 ? 'page' : undefined} className="min-w-0 break-words font-medium text-[var(--title)]">{b.label}</span>
                )}
              </Fragment>
            ))}
          </nav>
        )}
        {!breadcrumbs && back && (
          <Link
            href={back.href}
            className="mb-1 inline-flex items-center gap-1 rounded-sm text-[12px] text-[var(--muted)] transition-colors hover:text-[var(--title)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            {back.label}
          </Link>
        )}
        {eyebrow && !back && !breadcrumbs && <p className="eyebrow mb-1">{eyebrow}</p>}
        <h1
          id={titleId}
          tabIndex={titleId ? -1 : undefined}
          className="break-words text-[clamp(1.5rem,2.2vw,2rem)] font-semibold leading-tight tracking-[-0.03em] text-[var(--title)] outline-none"
        >
          {title}
        </h1>
        {description && <p className={`mt-1.5 ${typeof description === 'string' ? 'max-sm:hidden' : ''} max-w-[68ch] [overflow-wrap:anywhere] text-sm leading-relaxed text-[var(--muted)]`}>{description}</p>}
      </div>
      {(children || action) && (
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 sm:justify-end">
          {children}
          {action && (
            <Button asChild>
              <Link href={action.href}>{action.label}</Link>
            </Button>
          )}
        </div>
      )}
    </header>
  );
}
