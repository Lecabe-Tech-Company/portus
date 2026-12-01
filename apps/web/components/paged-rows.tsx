'use client';

import type { ReactNode } from 'react';
import { DataTablePagination, usePagination } from '@/components/ui/data-table';

export function PagedRows<T>({ rows, children }: { rows: T[]; children: (visible: T[]) => ReactNode }) {
  const { pageItems, pagination } = usePagination(rows, { pageSize: 6 });
  return (
    <>
      {children(pageItems)}
      {pagination.totalPages > 1 && (
        <div className="border-t border-[var(--border)] px-4 py-2.5"><DataTablePagination {...pagination} /></div>
      )}
    </>
  );
}
