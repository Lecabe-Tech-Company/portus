'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

type SwitchProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> & {
  /** `mixed` quando a chave representa um grupo ligado só em parte. */
  checked: boolean | 'mixed';
  onCheckedChange: (checked: boolean) => void;
};

/** Chave liga e desliga, com efeito imediato. Exige nome acessível (`aria-label` ou `aria-labelledby`). */
export const Switch = React.forwardRef<HTMLButtonElement, SwitchProps>(({ checked, onCheckedChange, className, onClick, ...props }, ref) => (
  <button
    ref={ref}
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={(event) => {
      onClick?.(event);
      if (!event.defaultPrevented) onCheckedChange(checked !== true);
    }}
    className={cn(
      'group relative h-6 min-h-0! w-10 shrink-0 rounded-full border border-[var(--border-strong)] bg-[var(--background)] p-[3px] disabled:opacity-50',
      // Área de toque maior que o desenho.
      "before:absolute before:-inset-x-1 before:-inset-y-2.5 before:content-['']",
      'aria-checked:border-[var(--positive)] aria-checked:bg-[var(--positive)]',
      className,
    )}
    {...props}
  >
    <span className="block size-4 rounded-full bg-[var(--border-strong)] transition-transform duration-200 ease-[cubic-bezier(.2,.8,.2,1)] group-aria-checked:translate-x-4 group-aria-checked:bg-[var(--background)] group-aria-[checked=mixed]:translate-x-2" />
  </button>
));
Switch.displayName = 'Switch';
