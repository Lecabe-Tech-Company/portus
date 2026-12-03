'use client';

import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Placeholder com a mesma geometria do conteúdo final (layout previsível). */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden="true"
      className={cn('motion-safe:animate-pulse rounded-[var(--radius-control)] bg-[var(--surface-muted)]', className)}
      {...props}
    />
  );
}

/** UX-01: linhas de lista em carregamento, com a altura real da linha para não deslocar o layout. */
export function SkeletonRows({ count = 6, rowHeight = 56, className }: { count?: number; rowHeight?: number; className?: string }) {
  return (
    <div role="status" aria-label="Carregando" className={cn('grid divide-y divide-[var(--border)]', className)}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 px-3" style={{ height: rowHeight }}>
          <Skeleton className="size-2.5 rounded-full" />
          <div className="grid flex-1 gap-1.5">
            <Skeleton className="h-3 w-1/3" />
            <Skeleton className="h-2.5 w-1/2" />
          </div>
          <Skeleton className="h-6 w-16" />
        </div>
      ))}
    </div>
  );
}

/**
 * UX-01: ação de duração imprevisível (testar endpoint, importar, OAuth): spinner com tempo decorrido.
 * Não use para carregar listas ou telas de layout conhecido; para isso há o Skeleton.
 */
export function Pending({ label, className }: { label: string; className?: string }) {
  const [seconds, setSeconds] = React.useState(0);
  React.useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div role="status" aria-live="polite" className={cn('flex items-center gap-2 text-[13px] text-[var(--muted)]', className)}>
      <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
      <span>{label}</span>
      {seconds > 0 && <span className="tabular-nums">· {seconds}s</span>}
    </div>
  );
}
