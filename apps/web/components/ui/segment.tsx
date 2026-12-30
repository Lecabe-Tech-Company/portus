'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  count?: number;
}

/** Escolha única entre poucas opções curtas: período, medida ou recorte. Para trocar de conteúdo, use `Tabs`. */
export function Segment<T extends string>({ label, options, value, onChange, disabled, className }: {
  /** Nome do grupo para leitor de tela. */
  label: string;
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={cn('inline-flex max-w-full gap-1 overflow-x-auto rounded-[var(--radius-control)] bg-[var(--surface-muted)] p-1 [scrollbar-width:none]', className)}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === value} disabled={disabled} onClick={() => onChange(option.value)}
          className="h-6 min-h-0! shrink-0 whitespace-nowrap rounded-md px-2 text-[13px] text-[var(--muted)] hover:text-[var(--title)] focus-visible:-outline-offset-2 disabled:opacity-50 aria-pressed:bg-[var(--selected)] aria-pressed:font-[475] aria-pressed:text-[var(--on-selected)] max-lg:h-8 max-lg:px-3">
          {option.label}{' '}
          {option.count !== undefined && <span className="tabular ml-1 text-[12px] opacity-80">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}
