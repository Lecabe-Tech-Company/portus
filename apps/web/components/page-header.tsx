import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

/**
 * Título preto à esquerda, ações à direita (uma primária, demais secundárias).
 * `action` gera o botão primário; `children` recebe ações secundárias.
 */
export function PageHeader({
  title,
  description,
  action,
  back,
  eyebrow,
  titleId,
  children,
}: {
  title: string;
  description?: ReactNode;
  action?: { label: string; href: string };
  back?: { label: string; href: string };
  eyebrow?: string;
  titleId?: string;
  children?: ReactNode;
}) {
  return (
    <header className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && (
          <Link
            href={back.href}
            className="mb-1 inline-flex items-center gap-1 text-[12px] text-muted-foreground rounded-sm transition-colors hover:text-[var(--accent)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            {back.label}
          </Link>
        )}
        {eyebrow && !back && <p className="mb-1 text-[12px] text-muted-foreground">{eyebrow}</p>}
        <h1
          id={titleId}
          tabIndex={titleId ? -1 : undefined}
          className="text-[22px] font-semibold leading-7 tracking-[-0.02em] text-foreground outline-none"
        >
          {title}
        </h1>
        {description && <p className="mt-1 max-w-2xl text-[13px] leading-5 text-muted-foreground">{description}</p>}
      </div>
      {(children || action) && (
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0 sm:justify-end">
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
