'use client';

import { CopyButton } from '@/components/copy-button';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/** Os códigos aparecem uma única vez, por isso ficam num diálogo que pede uma resposta. */
export function RecoveryCodesDialog({ codes, onClose }: { codes: string[] | null; onClose: () => void }) {
  return (
    <Dialog open={Boolean(codes)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm" onPointerDownOutside={(event) => event.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Guarde seus códigos de recuperação</DialogTitle>
          <DialogDescription>Cada código vale uma vez, se você perder o celular. Eles não aparecem de novo.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <ul className="code-block grid grid-cols-2 gap-2 rounded-[var(--radius-card)] bg-[var(--tile)] p-4 text-[13px] text-[var(--title)] max-[360px]:grid-cols-1">
            {codes?.map((code) => <li key={code}>{code}</li>)}
          </ul>
        </DialogBody>
        <DialogFooter>
          <CopyButton value={codes?.join('\n') ?? ''} label="Copiar todos" className="h-8 justify-center max-sm:h-10" />
          <Button onClick={onClose} className="max-sm:h-10">Guardei</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
