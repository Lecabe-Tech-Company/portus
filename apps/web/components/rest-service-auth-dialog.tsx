'use client';

import { RestServiceAuthForm } from '@/components/rest-service-auth-form';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { RestEndpointSummary, RestServiceSummary } from '@/lib/types';

/** A autenticação da API sem sair da edição do endpoint. */
export function RestServiceAuthDialog({ open, onOpenChange, service, endpoints, onSaved }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  service: RestServiceSummary | null;
  endpoints: RestEndpointSummary[];
  onSaved: (service: RestServiceSummary) => void;
}) {
  if (!service) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Autenticação de {service.name}</DialogTitle>
          <DialogDescription>Vale para todos os endpoints desta API que usam a autenticação dela.</DialogDescription>
        </DialogHeader>
        <DialogBody><RestServiceAuthForm service={service} endpoints={endpoints} onSaved={onSaved} onCancel={() => onOpenChange(false)} layout="dialog" /></DialogBody>
      </DialogContent>
    </Dialog>
  );
}
