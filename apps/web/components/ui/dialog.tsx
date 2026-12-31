'use client';

import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Diálogo único do produto : título e texto curto no topo,
 * corpo rolável e ações à direita no rodapé.
 * Radix cuida de Esc, foco inicial, trap de foco e retorno de foco ao gatilho.
 */
export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;
export const DialogPortal = DialogPrimitive.Portal;

export const DialogOverlay = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      'fixed inset-0 z-[60] bg-[var(--overlay)] data-[state=open]:animate-[fade-in_150ms_ease-out]',
      className,
    )}
    {...props}
  />
));
DialogOverlay.displayName = 'DialogOverlay';

const sizes = {
  sm: 'sm:max-w-[480px]',
  md: 'sm:max-w-[560px]',
  lg: 'sm:max-w-[720px]',
  xl: 'sm:max-w-[860px]',
} as const;

export const DialogContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    size?: keyof typeof sizes;
    hideClose?: boolean;
  }
>(({ className, children, size = 'sm', hideClose, ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'fixed inset-x-0 bottom-0 z-[60] flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[var(--radius-modal)] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] outline-none shadow-[var(--shadow-modal)]',
        'sm:inset-auto sm:left-1/2 sm:top-1/2 sm:max-h-[88dvh] sm:w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[var(--radius-modal)]',
        'data-[state=open]:animate-[dialog-in_200ms_cubic-bezier(.2,.8,.2,1)]',
        sizes[size],
        className,
      )}
      {...props}
    >
      {children}
      {!hideClose && (
        <DialogPrimitive.Close
          className="absolute right-5 top-5 grid h-8 w-8 cursor-pointer place-items-center rounded-[var(--radius-control)] text-[var(--muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--title)]"
          aria-label="Fechar"
        >
          <X className="h-4 w-4" />
        </DialogPrimitive.Close>
      )}
    </DialogPrimitive.Content>
  </DialogPortal>
));
DialogContent.displayName = 'DialogContent';

export function DialogHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('shrink-0 px-6 pb-2 pt-6 pr-16', className)} {...props} />;
}

export const DialogTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('text-[20px] leading-7 text-[var(--title)]', className)}
    {...props}
  />
));
DialogTitle.displayName = 'DialogTitle';

export const DialogDescription = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('mt-1.5 text-[14px] leading-[1.45] text-[var(--muted)]', className)}
    {...props}
  />
));
DialogDescription.displayName = 'DialogDescription';

export function DialogBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('min-h-0 flex-1 overflow-y-auto px-6 py-5', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex shrink-0 flex-col-reverse gap-3 border-t border-[var(--border)] px-6 py-4 sm:flex-row sm:items-center sm:justify-end',
        'pb-[max(1rem,env(safe-area-inset-bottom))] [&>button]:w-full sm:[&>button]:w-auto [&>a]:w-full sm:[&>a]:w-auto',
        className,
      )}
      {...props}
    />
  );
}

/* ---------------------------------------------------------------- Sheet (navegação no celular) */

export const SheetContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { side?: 'left' | 'right' }
>(({ className, children, side = 'left', ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'fixed inset-y-0 z-[60] flex w-[min(86vw,300px)] flex-col bg-[var(--surface)] outline-none',
        side === 'left' ? 'left-0 border-r data-[state=open]:animate-[sheet-left_240ms_cubic-bezier(.2,.8,.2,1)]' : 'right-0 border-l data-[state=open]:animate-[sheet-right_240ms_cubic-bezier(.2,.8,.2,1)]',
        'border-[var(--border)]',
        className,
      )}
      {...props}
    >
      {children}
    </DialogPrimitive.Content>
  </DialogPortal>
));
SheetContent.displayName = 'SheetContent';
