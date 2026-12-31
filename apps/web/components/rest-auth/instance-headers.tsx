'use client';

import { useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'react-toastify';
import { ErrorState } from '@/components/empty-state';
import { blankHeader, HeaderFields, headerFieldsFrom, headerPayload } from '@/components/rest-apis/header-fields';
import { Button } from '@/components/ui/button';
import { api, errorMessage } from '@/lib/api';
import type { RestServiceSummary } from '@/lib/types';

/** Chaves e dados que acompanham toda chamada desta instância, também na hora de buscar o token. */
export function InstanceHeaders({ service, onSaved }: { service: RestServiceSummary; onSaved: () => void }) {
  const [fields, setFields] = useState(() => headerFieldsFrom(service.headerFields, service.instanceHeaders));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const updated = await api.patch<RestServiceSummary>(`/rest-services/${service.id}/headers`, headerPayload(fields));
      setFields(headerFieldsFrom(updated.headerFields, updated.instanceHeaders));
      onSaved();
      toast.success('Cabeçalhos salvos.');
    } catch (cause) {
      setError(errorMessage(cause));
    }
    setSaving(false);
  }

  return (
    <form onSubmit={save} noValidate className="grid max-w-[880px] gap-4">
      <p className="max-w-[72ch] text-[14px] leading-5">Chaves e dados que vão em toda chamada desta instância, e também quando o Plugway busca o token. Ficam criptografados.</p>
      <HeaderFields fields={fields} onChange={setFields} disabled={saving} />
      <Button type="button" variant="link" className="justify-self-start px-0 max-lg:min-h-10" disabled={saving} onClick={() => setFields([...fields, blankHeader()])}><Plus aria-hidden="true" /> Cabeçalho</Button>
      {error && <ErrorState message={error} />}
      <Button type="submit" size="lg" loading={saving} className="justify-self-start">Salvar cabeçalhos</Button>
    </form>
  );
}
