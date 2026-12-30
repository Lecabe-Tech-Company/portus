'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

/** Fim de uma lista que cresce ao rolar: skeleton das próximas linhas e um botão para quem usa teclado. */
export const LoadMore = React.forwardRef<HTMLDivElement, { onClick: () => void; rows?: number; className?: string }>(
  ({ onClick, rows = 3, className }, ref) => (
    <div ref={ref} className={cn('grid gap-2 py-2', className)}>
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-10" />)}
      <Button type="button" variant="link" size="sm" className="justify-self-center" onClick={onClick}>Mostrar mais</Button>
    </div>
  ),
);
LoadMore.displayName = 'LoadMore';
