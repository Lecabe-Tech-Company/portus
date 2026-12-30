'use client';

import { useEffect, useState } from 'react';
import { toast } from 'react-toastify';
import { ErrorState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { slugify } from '@/lib/hooks';
import type { RestServiceSummary } from '@/lib/types';

export function RestServiceDialog({
  open,
  onOpenChange,
  initial,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initial?: RestServiceSummary | null;
  onSaved: (svc: RestServiceSummary) => void;
}) {
  const editing = Boolean(initial);
  // Instância de um modelo: o servidor não aceita trocar o endereço, porque os endpoints já nasceram com ele.
  const fixedUrl = Boolean(initial?.definitionId);
  const noun = fixedUrl ? 'instância' : 'API';
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? '');
    setSlug(initial?.slug ?? '');
    setSlugTouched(Boolean(initial));
    setDescription(initial?.description ?? '');
    setBaseUrl(initial?.baseUrl ?? '');
    setErrors({});
    setError(null);
  }, [open, initial]);

  function onNameChange(value: string) {
    setName(value);
    if (!slugTouched) setSlug(slugify(value));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setError(null);
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        slug: slug.trim().toLowerCase(),
        description: description.trim(),
        baseUrl: baseUrl.trim() || null,
      };
      const saved = editing
        ? await api.patch<RestServiceSummary>(`/rest-services/${initial!.id}`, payload)
        : await api.post<RestServiceSummary>('/rest-services', payload);
      toast.success(editing ? 'Dados salvos.' : 'API criada.');
      onSaved(saved);
      onOpenChange(false);
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err));
    }
    setSaving(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DialogHeader>
          <DialogTitle>{editing ? `Editar ${noun}` : 'Criar API sem importar'}</DialogTitle>
          <DialogDescription>
            {editing ? 'O nome e a descrição ajudam a reconhecer na lista e nas permissões.' : 'Use quando não há documentação para ler. Depois você cria os endpoints um a um.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
          <DialogBody className="grid gap-4">
            <FormField id="svc-name" label="Nome" required error={errors.name}>
              <Input placeholder="Ex.: CRM, ERP Financeiro, Loja" value={name} onChange={(e) => onNameChange(e.target.value)} />
            </FormField>
            <FormField id="svc-slug" label="Identificador" required hint="De 2 a 40 letras minúsculas, números ou hífen." error={errors.slug}>
              <Input
                className="code-block"
                placeholder="erp-financeiro"
                value={slug}
                onChange={(e) => {
                  setSlugTouched(true);
                  setSlug(e.target.value.toLowerCase());
                }}
              />
            </FormField>
            <FormField
              id="svc-base-url"
              label="Endereço da API"
              optional={!fixedUrl}
              hint={fixedUrl ? 'Fixo nesta instância. Para usar outro endereço, crie uma nova instância.' : 'O começo comum dos endpoints.'}
              error={errors.baseUrl}
            >
              <Input
                className="code-block"
                placeholder="https://api.empresa.com/v1"
                disabled={fixedUrl}
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
              />
            </FormField>
            <FormField id="svc-desc" label="Descrição" optional error={errors.description}>
              <Textarea
                rows={2}
                placeholder="Pedidos, clientes e faturamento"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </FormField>
            {error && <ErrorState message={error} />}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" loading={saving} disabled={!name.trim() || !slug.trim()}>
              {editing ? 'Salvar' : 'Criar API'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
