'use client';

import { useState, type FormEvent } from 'react';
import { Check, ChevronRight, LockKeyhole, Plus } from 'lucide-react';
import { ErrorState } from '@/components/empty-state';
import { blankHeader, HeaderFields, headerPayload, type HeaderField } from '@/components/rest-apis/header-fields';
import { fold } from '@/components/rest-apis/model';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { api, errorMessage } from '@/lib/api';
import { slugify } from '@/lib/hooks';
import type { RestServiceSummary } from '@/lib/types';

export interface ImportedApi {
  id: string;
  name: string;
  slug: string;
  baseUrl: string;
  help: string;
  headers: HeaderField[];
  /** O provedor pede login (OAuth): as credenciais são configuradas depois de criar. */
  needsLogin: boolean;
}

/** "Omie, Loja Centro": o nome da API entra junto porque outras telas listam as instâncias soltas. */
const fullName = (apiName: string, name: string) => (fold(name).includes(fold(apiName)) ? name : `${apiName}, ${name}`).slice(0, 80);

/** Endereço e credenciais de uma conta ou loja. */
export function InstanceForm({ source, onCreated, onCancel }: { source: ImportedApi; onCreated: (service: RestServiceSummary, warning?: string) => void; onCancel?: () => void }) {
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState(source.baseUrl);
  const [slug, setSlug] = useState<string | null>(null);
  const [headers, setHeaders] = useState<HeaderField[]>(source.headers);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [checked, setChecked] = useState(false);
  const finalSlug = slug ?? slugify(`${source.slug} ${name}`);
  const nameError = checked && !name.trim() ? 'Dê um nome para reconhecer a instância.' : '';
  const urlError = checked && !/^https?:\/\/\S+$/.test(baseUrl.trim()) ? 'Precisa começar com https://' : '';

  async function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (!name.trim() || !/^https?:\/\/\S+$/.test(baseUrl.trim())) return;
    setSaving(true);
    setError('');
    try {
      const created = await api.post<{ id: string }>(`/rest-api-definitions/${source.id}/instances`, { name: fullName(source.name, name.trim()), slug: finalSlug, baseUrl: baseUrl.trim() });
      const filled = headerPayload(headers).filter((header) => header.value);
      // A instância já existe daqui em diante: uma falha nos cabeçalhos vira aviso, não um segundo cadastro.
      let warning: string | undefined;
      if (filled.length) await api.patch(`/rest-services/${created.id}/headers`, filled).catch((cause) => { warning = errorMessage(cause); });
      onCreated(await api.get<RestServiceSummary>(`/rest-services/${created.id}`), warning);
    } catch (cause) {
      setError(errorMessage(cause));
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="grid max-w-[880px] gap-4">
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <FormField id="instance-name" label="Nome da instância" error={nameError}>
          <Input autoFocus className="h-10" maxLength={60} autoComplete="off" placeholder="Ex.: Loja São Paulo" value={name} disabled={saving} onChange={(event) => setName(event.target.value)} />
        </FormField>
        <FormField id="instance-url" label="Endereço da API" error={urlError}>
          <Input type="url" className="h-10 font-mono" autoComplete="off" spellCheck={false} value={baseUrl} disabled={saving} onChange={(event) => setBaseUrl(event.target.value)} />
        </FormField>
      </div>
      {source.help && <p className="text-[13px] leading-5 text-[var(--muted)]">{source.help}</p>}
      {source.needsLogin && <p className="text-[13px] leading-5 text-[var(--text)]">Esta API usa login no provedor. Crie a instância e, em seguida, configure o acesso.</p>}
      <HeaderFields fields={headers} onChange={setHeaders} disabled={saving} />
      <Button type="button" variant="link" className="justify-self-start px-0 max-lg:min-h-10" disabled={saving} onClick={() => setHeaders([...headers, blankHeader()])}><Plus aria-hidden="true" /> Cabeçalho desta instância</Button>
      <details className="group">
        <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1 rounded-[var(--radius-control)] text-[13px] font-[475] text-[var(--accent-strong)] max-lg:min-h-10">
          <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden="true" /> Identificador
        </summary>
        <FormField id="instance-slug" label="Identificador" className="mt-2 max-w-96" hint="De 2 a 40 letras minúsculas, números ou hífen. Entra no nome técnico de cada endpoint.">
          <Input className="font-mono max-lg:h-10" maxLength={40} value={finalSlug} disabled={saving} onChange={(event) => setSlug(event.target.value.toLowerCase())} />
        </FormField>
      </details>
      {error && <ErrorState message={error} />}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="lg" loading={saving}><Check aria-hidden="true" /> Criar instância</Button>
        {onCancel && <Button type="button" size="lg" variant="ghost" disabled={saving} onClick={onCancel}>Cancelar</Button>}
      </div>
      <p className="flex items-start gap-2 text-[13px] leading-5 text-[var(--muted)]"><LockKeyhole className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> As credenciais ficam criptografadas e ninguém consegue ler depois.</p>
    </form>
  );
}
