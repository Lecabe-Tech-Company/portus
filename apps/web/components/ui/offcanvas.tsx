'use client';

import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { DialogOverlay, DialogPortal } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

export const Offcanvas = DialogPrimitive.Root;
export const OffcanvasTrigger = DialogPrimitive.Trigger;
export const OffcanvasClose = DialogPrimitive.Close;

/**
 * Painel lateral responsivo (30% em telas grandes xl:, 50% em telas médias md:, 100% no celular).
 * Usa Radix Dialog para trap de foco, fechamento via Esc e retorno de foco ao elemento acionador.
 */
export const OffcanvasContent = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & {
    side?: 'right' | 'left';
    hideClose?: boolean;
  }
>(({ className, children, side = 'right', hideClose, ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'fixed inset-y-0 z-[70] flex w-full flex-col bg-[var(--surface)] text-[var(--text)] outline-none shadow-[var(--shadow-modal)]',
        'md:w-[50vw] md:min-w-[420px] xl:w-[30vw] xl:min-w-[420px] max-w-[720px]',
        side === 'right'
          ? 'right-0 border-l border-[var(--border)] data-[state=open]:animate-[sheet-right_180ms_ease-out]'
          : 'left-0 border-r border-[var(--border)] data-[state=open]:animate-[sheet-left_180ms_ease-out]',
        className,
      )}
      {...props}
    >
      {children}
      {!hideClose && (
        <DialogPrimitive.Close
          className="absolute right-4 top-4 grid h-8 w-8 cursor-pointer place-items-center rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--title)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]"
          aria-label="Fechar painel"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </DialogPrimitive.Close>
      )}
    </DialogPrimitive.Content>
  </DialogPortal>
));
OffcanvasContent.displayName = 'OffcanvasContent';

export function OffcanvasHeader({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('shrink-0 border-b border-[var(--border)] px-5 py-4 pr-14', className)} {...props} />;
}

export const OffcanvasTitle = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('text-[16px] font-semibold leading-6 tracking-[-0.01em] text-[var(--title)]', className)}
    {...props}
  />
));
OffcanvasTitle.displayName = 'OffcanvasTitle';

export const OffcanvasDescription = React.forwardRef<
  React.ComponentRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('mt-1 text-[12.5px] leading-5 text-[var(--muted)]', className)}
    {...props}
  />
));
OffcanvasDescription.displayName = 'OffcanvasDescription';

export function OffcanvasBody({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('min-h-0 flex-1 overflow-y-auto px-5 py-4', className)} {...props} />;
}

export function OffcanvasFooter({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--surface-footer)] px-5 py-3.5',
        className,
      )}
      {...props}
    />
  );
}
