import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Botão único do produto. Estados (hover, active, foco, loading, disabled) moram aqui;
 * telas não devem ajustar cor ou altura de um botão isolado.
 */
const buttonVariants = cva(
  [
    'relative inline-flex cursor-pointer select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] font-[475]',
    'disabled:pointer-events-none disabled:opacity-50 aria-busy:pointer-events-none',
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
  ].join(' '),
  {
    variants: {
      variant: {
        default: 'bg-[var(--accent)] font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]',
        primary: 'bg-[var(--accent)] font-semibold text-[var(--on-accent)] hover:bg-[var(--accent-hover)]',
        outline: 'border border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--title)] hover:bg-[var(--accent-soft-hover)]',
        secondary: 'bg-[var(--tile)] text-[var(--title)] hover:bg-[var(--surface-hover)]',
        ghost: 'text-[var(--text)] hover:bg-[var(--surface-hover)] hover:text-[var(--title)]',
        destructive: 'bg-[var(--danger)] font-semibold text-[var(--surface)] hover:bg-[var(--danger-hover)]',
        'destructive-outline': 'border border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)] hover:border-[var(--danger)]',
        link: 'h-auto px-0 text-[var(--accent-strong)] underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-8 px-4 text-[13px]',
        sm: 'h-7 px-3 text-[12px]',
        lg: 'h-10 px-6 text-[14px]',
        icon: 'size-8 text-[13px]',
        'icon-sm': 'size-7 text-[12px]',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
  /** Mantém a largura, mostra indicador e bloqueia novo envio. */
  loading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, loading = false, disabled, children, ...props }, ref) => {
    if (asChild) {
      return (
        <Slot ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props}>
          {children}
        </Slot>
      );
    }
    return (
      <button
        ref={ref}
        className={cn(buttonVariants({ variant, size }), className)}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        {...props}
      >
        {loading ? (
          <>
            <span className="invisible inline-flex items-center gap-2">{children}</span>
            <span className="absolute inset-0 grid place-items-center">
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            </span>
          </>
        ) : (
          children
        )}
      </button>
    );
  },
);
Button.displayName = 'Button';

/** Botão só com ícone: exige nome acessível. */
export const IconButton = React.forwardRef<
  HTMLButtonElement,
  Omit<ButtonProps, 'size'> & { 'aria-label': string; size?: 'default' | 'sm' }
>(({ size = 'default', variant = 'ghost', title, ...props }, ref) => (
  <Button
    ref={ref}
    type="button"
    variant={variant}
    size={size === 'sm' ? 'icon-sm' : 'icon'}
    title={title ?? props['aria-label']}
    {...props}
  />
));
IconButton.displayName = 'IconButton';

export { buttonVariants };
