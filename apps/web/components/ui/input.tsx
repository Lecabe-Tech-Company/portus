import * as React from 'react';
import { cn } from '@/lib/utils';

/** Classes compartilhadas por todos os controles de formulário (Input, Select, Combobox…). */
export const controlClasses = cn(
  'w-full rounded-[var(--radius-field)] border border-[var(--border-field)] bg-[var(--surface)] text-base sm:text-[13px] text-[var(--title)] outline-none',
  'transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--placeholder)]',
  'hover:border-[var(--border-strong)]',
  'caret-[var(--accent-strong)] focus-visible:border-[var(--focus-ring)] focus-visible:shadow-[0_0_0_1px_var(--focus-ring),0_0_0_3px_var(--accent-soft)]',
  'aria-[invalid=true]:border-[var(--danger)]',
  'disabled:cursor-not-allowed disabled:bg-[var(--surface-muted)] disabled:text-[var(--muted)]',
);

export const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<'input'>>(
  ({ className, type, ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(controlClasses, 'flex h-8 px-2.5', type === 'number' && 'tabular-nums', type === 'file' && 'h-auto min-h-8 items-center py-0.5 pl-0.5', className)}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
