'use client';

import Link from 'next/link';
import { ChevronLeft, PanelLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { useSidebar } from '@/components/shell/sidebar-state';
import { Button } from '@/components/ui/button';

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

function SidebarToggle() {
  const { collapsed, toggle } = useSidebar();
  const label = collapsed ? 'Expandir menu' : 'Recolher menu';
  return (
    <button type="button" onClick={toggle} aria-label={label} aria-expanded={!collapsed} title={`${label}  [`}
      className="-ml-2 hidden size-8 shrink-0 place-items-center rounded-[var(--radius-control)] text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--title)] lg:grid">
      <PanelLeft className="size-4" aria-hidden="true" />
    </button>
  );
}

/**
 * Barra da página: fica presa no topo com o nome da tela, a volta e as ações.
 * `search` ocupa o lugar do título quando a busca é o começo da tarefa; o título continua para leitor de tela.
 */
export function PageHeader({
  title,
  description,
  action,
  back,
  breadcrumbs,
  search,
  titleId,
  children,
}: {
  title: ReactNode;
  /** Texto simples vira ajuda para leitor de tela; conteúdo montado pela tela aparece sob a barra. */
  description?: ReactNode;
  action?: { label: string; href: string };
  back?: { label: string; href: string };
  breadcrumbs?: BreadcrumbItem[];
  search?: ReactNode;
  titleId?: string;
  children?: ReactNode;
}) {
  const parent = back ?? breadcrumbs?.slice(0, -1).findLast((item) => item.href);
  const plain = typeof description === 'string';
  return (
    <>
      <header className="sticky top-0 z-20 -mx-4 flex min-h-[var(--bar-height)] shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-[var(--border)] bg-[var(--background)] px-4 py-2 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        <div className="flex min-w-0 flex-[1_1_11rem] items-center gap-2">
          <SidebarToggle />
          {parent?.href && (
            <Link href={parent.href} className="-ml-1 inline-flex h-8 min-w-0 shrink-0 items-center gap-1 rounded-[var(--radius-control)] pl-1 pr-2 text-[13px] font-[475] text-[var(--accent-strong)] hover:bg-[var(--accent-soft)]">
              <ChevronLeft className="size-4 shrink-0" aria-hidden="true" />
              <span className="max-w-[12rem] truncate max-sm:max-w-[7rem]">{parent.label}</span>
            </Link>
          )}
          <h1 id={titleId} tabIndex={titleId ? -1 : undefined}
            className={search ? 'sr-only' : 'min-w-0 truncate text-[16px] leading-6 text-[var(--title)] outline-none'}>
            {title}
          </h1>
          {search && <div className="min-w-0 max-w-[560px] flex-1">{search}</div>}
        </div>
        {(children || action) && (
          <div className="page-actions flex min-w-0 max-w-full flex-wrap items-center gap-2 max-[359px]:gap-1 sm:justify-end">
            {children}
            {action && <Button asChild><Link href={action.href}>{action.label}</Link></Button>}
          </div>
        )}
      </header>
      {description && plain && <p className="sr-only">{description}</p>}
      <div className="h-4 shrink-0" aria-hidden="true" />
      {description && !plain && <div className="mb-3 max-w-[80ch] shrink-0 text-[13px] leading-5 text-[var(--muted)] [overflow-wrap:anywhere]">{description}</div>}
    </>
  );
}
