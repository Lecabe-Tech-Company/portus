'use client';

import { KeyRound } from 'lucide-react';
import { RestServiceAuthForm } from '@/components/rest-service-auth-form';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { RestEndpointSummary, RestServiceSummary } from '@/lib/types';

export function RestServiceAuthDialog({
  open,
  onOpenChange,
  service,
  endpoints,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  service: RestServiceSummary | null;
  endpoints: RestEndpointSummary[];
  onSaved: (svc: RestServiceSummary) => void;
}) {
  if (!service) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-[var(--accent-strong)]" />
            Autenticação da API — {service.name}
          </DialogTitle>
          <DialogDescription>
            Configure OAuth 2.0 ou um endpoint de geração de token uma única vez. Todos os endpoints desta API herdam e renovam o token automaticamente.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <RestServiceAuthForm
            service={service}
            endpoints={endpoints}
            onSaved={onSaved}
            onCancel={() => onOpenChange(false)}
            layout="dialog"
          />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
