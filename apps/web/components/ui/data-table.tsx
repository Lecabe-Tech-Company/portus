'use client';

import * as React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export const DEFAULT_PAGE_SIZE = 10;

export interface DataTablePaginationProps {
  page: number;
  totalPages: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
  onPageChange: (page: number) => void;
  /** Rótulo plural exibido no contador (ex.: "endpoints", "conectores"). */
  itemLabel?: string;
}

export function usePagination<T>(
  items: readonly T[],
  options?: {
    pageSize?: number;
    /** Valor serializado (ex.: filtros ativos) que reinicia a paginação para a página 1 ao mudar. */
    resetKey?: unknown;
    itemLabel?: string;
  },
) {
  const pageSize = options?.pageSize ?? DEFAULT_PAGE_SIZE;
  const resetKey = options?.resetKey;
  const itemLabel = options?.itemLabel ?? 'registros';
  const [page, setPage] = React.useState(1);

  React.useEffect(() => {
    setPage(1);
  }, [resetKey]);

  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);

  React.useEffect(() => {
    if (page !== safePage) setPage(safePage);
  }, [page, safePage]);

  const startOffset = (safePage - 1) * pageSize;
  const pageItems = React.useMemo(
    () => items.slice(startOffset, startOffset + pageSize),
    [items, startOffset, pageSize],
  );

  const startIndex = totalItems === 0 ? 0 : startOffset + 1;
  const endIndex = Math.min(startOffset + pageSize, totalItems);

  const pagination: DataTablePaginationProps = {
    page: safePage,
    totalPages,
    totalItems,
    startIndex,
    endIndex,
    onPageChange: (next) => setPage(Math.min(Math.max(1, next), totalPages)),
    itemLabel,
  };

  return {
    page: safePage,
    setPage,
    pageSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
    pageItems,
    pagination,
  };
}

function buildPageList(page: number, totalPages: number): (number | 'ellipsis')[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages: (number | 'ellipsis')[] = [1];
  const left = Math.max(2, page - 1);
  const right = Math.min(totalPages - 1, page + 1);

  if (left > 2) pages.push('ellipsis');
  for (let p = left; p <= right; p++) pages.push(p);
  if (right < totalPages - 1) pages.push('ellipsis');

  pages.push(totalPages);
  return pages;
}

export function DataTablePagination({
  page,
  totalPages,
  totalItems,
  startIndex,
  endIndex,
  onPageChange,
  itemLabel = 'registros',
}: DataTablePaginationProps) {
  if (totalItems === 0) return null;

  const pages = buildPageList(page, totalPages);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-[12.5px] text-[var(--muted)]">
      <span className="tabular">
        <span className="max-sm:hidden">Mostrando </span>
        <strong className="font-medium text-[var(--title)]">
          {startIndex}–{endIndex}
        </strong>{' '}
        de <strong className="font-medium text-[var(--title)]">{totalItems}</strong> <span className="max-sm:hidden">{itemLabel}</span>
      </span>

      {totalPages > 1 && (
        <nav aria-label="Paginação" className="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            aria-label="Página anterior"
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="max-sm:hidden">Anterior</span>
          </Button>

          {/* UX-01: no celular, "3/7" no lugar da lista de páginas, para o paginador nunca sair da tela. */}
          <span className="tabular px-2 text-[12px] font-medium text-[var(--title)] sm:hidden" aria-live="polite">{page}/{totalPages}</span>
          <div className="flex items-center gap-1 px-0.5 max-sm:hidden">
            {pages.map((entry, idx) =>
              entry === 'ellipsis' ? (
                <span key={`e-${idx}`} className="px-1.5 text-[var(--placeholder)]" aria-hidden="true">
                  …
                </span>
              ) : (
                <button
                  key={entry}
                  type="button"
                  aria-label={`Página ${entry}`}
                  aria-current={entry === page ? 'page' : undefined}
                  onClick={() => onPageChange(entry)}
                  className={cn(
                    'tabular inline-flex h-7 min-w-7 cursor-pointer items-center justify-center rounded-[var(--radius-control)] border px-2 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]',
                    entry === page
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)]',
                  )}
                >
                  {entry}
                </button>
              ),
            )}
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            aria-label="Próxima página"
          >
            <span className="max-sm:hidden">Próxima</span>
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </nav>
      )}
    </div>
  );
}

/**
 * Container plano para DataTables: apenas linha superior e inferior, sem caixa pesada.
 * Mantém scroll horizontal limpo quando há muitas colunas e paginação padronizada no rodapé.
 */
export function DataTableSection({
  toolbar,
  children,
  footer,
  pagination,
  className,
}: {
  toolbar?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  pagination?: DataTablePaginationProps;
  className?: string;
}) {
  return (
    <section className={cn('w-full', className)}>
      {toolbar && <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">{toolbar}</div>}
      <div className="border-y border-[var(--border)] bg-[var(--surface)]/75">{children}</div>
      {pagination ? (
        <div className="mt-3">
          <DataTablePagination {...pagination} />
        </div>
      ) : footer ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[var(--muted)]">
          {footer}
        </div>
      ) : null}
    </section>
  );
}
