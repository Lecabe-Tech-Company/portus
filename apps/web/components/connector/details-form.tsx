'use client';

import { useState } from 'react';
import { toast } from 'react-toastify';
import { ConnectorLogoField } from '@/components/connector-logo';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Segment } from '@/components/ui/segment';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import type { InstallationDetail } from '@/lib/types';
import { isCustomRemote } from './diagnosis';

export const TRANSPORTS = [{ value: 'http', label: 'HTTP' }, { value: 'sse', label: 'SSE (legado)' }] as const;

/** Nome, identificador, logo e, no conector por URL, endereço e transporte. */
export function DetailsForm({ inst, reload }: { inst: InstallationDetail; reload: () => Promise<void> }) {
  const custom = isCustomRemote(inst);
  const saved = { name: inst.name, slug: inst.slug, logoUrl: inst.customLogoUrl ?? null, url: inst.url ?? '', transport: inst.transport === 'sse' ? 'sse' as const : 'http' as const };
  const [form, setForm] = useState(saved);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const edit = (patch: Partial<typeof saved>) => setForm((current) => ({ ...current, ...patch }));
  const dirty = (Object.keys(saved) as (keyof typeof saved)[]).some((key) => form[key] !== saved[key]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!dirty) return;
    setSaving(true);
    setErrors({});
    try {
      const { name, slug, logoUrl, url, transport } = form;
      // Endereço e transporte derrubam a conexão atual no servidor, então só vão quando mudam.
      await api.patch(`/installations/${inst.id}`, {
        name, slug, logoUrl,
        ...(custom && url !== saved.url ? { url } : {}),
        ...(custom && transport !== saved.transport ? { transport } : {}),
      });
      toast.success('Configuração salva.');
      await reload();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    }
    setSaving(false);
  }

  return (
    <form onSubmit={save} noValidate className="grid gap-4 pb-6 pt-2">
      <h2 className="text-[16px] leading-6 text-[var(--title)]">Dados do conector</h2>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <FormField id="name" label="Nome" required error={errors.name}>
          <Input className="h-10" autoComplete="off" value={form.name} onChange={(event) => edit({ name: event.target.value })} />
        </FormField>
        <FormField id="slug" label="Identificador" required error={errors.slug} hint="Os agentes chamam o conector por este nome. Se mudar, os que usam o antigo recebem erro.">
          <Input className="code-block h-10" autoComplete="off" spellCheck={false} value={form.slug} onChange={(event) => edit({ slug: event.target.value.toLowerCase() })} />
        </FormField>
        {custom && (
          <>
            <FormField id="url" label="URL do servidor" required error={errors.url} className="sm:col-span-2">
              <Input className="code-block h-10" autoComplete="off" spellCheck={false} value={form.url} onChange={(event) => edit({ url: event.target.value })} />
            </FormField>
            <div className="grid justify-items-start gap-2 text-[13px]">
              <span className="font-medium text-[var(--muted)]">Transporte</span>
              <Segment label="Transporte" options={TRANSPORTS} value={form.transport} onChange={(transport) => edit({ transport })} />
            </div>
          </>
        )}
      </div>
      <ConnectorLogoField value={form.logoUrl} defaultLogoUrl={inst.template?.logoUrl} name={form.name || inst.name} transport={inst.transport} onChange={(logoUrl) => edit({ logoUrl })} error={errors.logoUrl} />
      <div className="flex gap-2">
        <Button type="submit" disabled={!dirty} loading={saving} className="max-lg:h-10">Salvar</Button>
        {dirty && <Button type="button" variant="ghost" className="max-lg:h-10" onClick={() => { setForm(saved); setErrors({}); }}>Descartar</Button>}
      </div>
    </form>
  );
}
