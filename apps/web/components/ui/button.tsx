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
    'relative inline-flex cursor-pointer select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-[var(--radius-control)] font-medium',
    'transition-[background-color,color,border-color,translate] duration-150 motion-safe:hover:-translate-y-px motion-safe:active:translate-y-0',
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]',
    'disabled:pointer-events-none disabled:opacity-50 aria-busy:pointer-events-none',
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
  ].join(' '),
  {
    variants: {
      variant: {
        default: 'bg-[var(--accent)] text-[var(--on-accent)] hover:bg-[var(--accent-hover)]',
        primary: 'bg-[var(--accent)] text-[var(--on-accent)] hover:bg-[var(--accent-hover)]',
        golden: 'bg-[#F4B13B] text-[#0F3D3A] hover:bg-[#E5A02A]',
        outline: 'border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--title)] hover:bg-[var(--surface-muted)]',
        secondary: 'bg-[var(--surface-warm)] text-[var(--title)] hover:bg-[var(--surface-muted)]',
        ghost: 'text-[var(--text)] hover:bg-[var(--surface-muted)] hover:text-[var(--title)]',
        destructive: 'bg-[var(--danger)] text-white hover:bg-[var(--danger-hover)]',
        'destructive-outline': 'border border-[var(--danger-border)] bg-[var(--surface)] text-[var(--danger)] hover:bg-[var(--danger-soft)]',
        link: 'h-auto px-0 text-[var(--accent)] underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-8 px-3 text-[13px]',
        sm: 'h-7 px-2.5 text-[12px]',
        lg: 'h-9 px-4 text-[13px]',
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
    variant={variant}
    size={size === 'sm' ? 'icon-sm' : 'icon'}
    title={title ?? props['aria-label']}
    {...props}
  />
));
IconButton.displayName = 'IconButton';

export { buttonVariants };
