'use client';

import { useState } from 'react';
import { toast } from 'react-toastify';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { api, errorMessage } from '@/lib/api';
import type { Template } from '@/lib/types';

/** App OAuth do conector. Em conector da comunidade o servidor só aceita remover o app ou ajustar os escopos. */
export function OAuthClientDialog({ template, onClose, onDone }: { template: Template; onClose: () => void; onDone: () => void }) {
  const [form, setForm] = useState({ clientId: '', clientSecret: '', scopes: template.oauthScopes ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/admin/templates/${template.id}/oauth-client`, {
        clientId: form.clientId || null,
        clientSecret: form.clientSecret || undefined,
        scopes: form.scopes || undefined,
      });
      toast.success('App OAuth salvo.');
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="md">
        <form onSubmit={save} noValidate className="flex min-h-0 flex-col">
          <DialogHeader>
            <DialogTitle>App OAuth de {template.name}</DialogTitle>
            <DialogDescription>
              Usado por quem instala este conector sem trazer o próprio app. No provedor, a URL de retorno é{' '}
              <code className="code-block break-all">/api/oauth/upstream/callback</code> neste Plugway.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4">
            <p className="text-[13px] text-[var(--text)]">
              {template.hasStaticOAuthClient
                ? 'Já existe um app configurado. Salvar com o Client ID vazio remove esse app.'
                : 'Nenhum app configurado. Cada pessoa usa o registro automático do provedor ou o próprio app.'}
            </p>
            <FormField id="a-cid" label="Client ID" error={error}>
              <Input className="code-block h-10" value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} />
            </FormField>
            <FormField id="a-sec" label="Client secret" optional>
              <Input type="password" autoComplete="off" className="code-block h-10" value={form.clientSecret} onChange={(e) => setForm({ ...form, clientSecret: e.target.value })} />
            </FormField>
            <FormField id="a-scopes" label="Escopos padrão" optional>
              <Input className="code-block h-10" value={form.scopes} onChange={(e) => setForm({ ...form, scopes: e.target.value })} />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
            <Button type="submit" loading={busy}>Salvar</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
