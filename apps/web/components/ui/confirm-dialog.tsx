'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

type ConfirmOptions = {
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};

type Pending = ConfirmOptions & { resolve: (value: boolean) => void };

let push: ((pending: Pending) => void) | null = null;

/**
 * Substitui window.confirm por um diálogo no padrão do produto.
 * A confirmação destrutiva nomeia o item no título ou na descrição.
 */
export function confirmAction(options: ConfirmOptions | string): Promise<boolean> {
  const normalized = typeof options === 'string' ? { title: options } : options;
  if (!push) return Promise.resolve(window.confirm(normalized.title));
  return new Promise((resolve) => push!({ ...normalized, resolve }));
}

export function ConfirmDialogHost() {
  const [pending, setPending] = useState<Pending | null>(null);

  useEffect(() => {
    push = (next) => setPending(next);
    return () => {
      push = null;
    };
  }, []);

  function close(value: boolean) {
    pending?.resolve(value);
    setPending(null);
  }

  return (
    <Dialog open={Boolean(pending)} onOpenChange={(open) => !open && close(false)}>
      {pending && (
        <DialogContent size="sm" role="alertdialog">
          <DialogHeader className="flex gap-4 border-b-0 pb-2">
            {pending.destructive && (
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]">
                <AlertTriangle className="h-[18px] w-[18px]" aria-hidden="true" />
              </span>
            )}
            <div className="min-w-0">
              <DialogTitle className="text-[18px] leading-6">{pending.title}</DialogTitle>
              {pending.description ? (
                <DialogDescription>{pending.description}</DialogDescription>
              ) : (
                <DialogDescription className="sr-only">Confirme para continuar.</DialogDescription>
              )}
            </div>
          </DialogHeader>
          <DialogFooter className="mt-4">
            <Button variant="outline" onClick={() => close(false)}>
              {pending.cancelLabel ?? 'Cancelar'}
            </Button>
            <Button autoFocus variant={pending.destructive ? 'destructive' : 'default'} onClick={() => close(true)}>
              {pending.confirmLabel ?? 'Confirmar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
