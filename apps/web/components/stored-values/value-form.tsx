'use client';

import { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { DetailActions } from '@/components/detail-panel';
import { ErrorState } from '@/components/empty-state';
import { KIND, looksSecret, reference, splitOrigins, toName, validate, type ValueDraft } from '@/components/stored-values/value-rules';
import { Button, IconButton } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Segment } from '@/components/ui/segment';
import { Textarea } from '@/components/ui/textarea';
import { ApiError, api, errorMessage } from '@/lib/api';
import type { StoredValueMetadata } from '@/lib/types';

const FIELD = 'h-10';

/** Cria um valor ou edita um existente. Nome e tipo não mudam depois de criados. */
export function ValueForm({ item, initialKind, taken, onDirtyChange, onCancel, onSaved, onReload }: {
  item: StoredValueMetadata | null;
  initialKind: ValueDraft['kind'];
  taken: ReadonlySet<string>;
  onDirtyChange: (dirty: boolean) => void;
  onCancel: () => void;
  onSaved: (saved: StoredValueMetadata) => void;
  /** Outra pessoa ou aba mudou o valor: recomeça da versão atual. */
  onReload: () => void;
}) {
  const [start] = useState<ValueDraft>(() => ({ kind: item?.kind ?? initialKind, name: item?.name ?? '', value: item?.value ?? '', origins: item?.allowedOrigins.join('\n') ?? '', description: item?.description ?? '' }));
  const [draft, setDraft] = useState(start);
  const [errors, setErrors] = useState<ReturnType<typeof validate>>({});
  const [failure, setFailure] = useState<{ message: string; stale: boolean } | null>(null);
  const [visible, setVisible] = useState(false);
  const [saving, setSaving] = useState(false);
  const secret = draft.kind === 'secret';

  const dirty = (['name', 'value', 'origins', 'description'] as const).some((key) => draft[key] !== start[key]);
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  function set(patch: Partial<ValueDraft>) {
    setDraft((current) => ({ ...current, ...patch }));
    setErrors({});
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const found = validate(draft, Boolean(item), taken);
    setErrors(found);
    const [wrong] = Object.keys(found);
    if (wrong) return document.getElementById(`sv-${wrong}`)?.focus();
    setSaving(true);
    setFailure(null);
    // O servidor confere cada endereço de novo: só vão quando mudam.
    const origins = secret && draft.origins !== start.origins ? { allowedOrigins: splitOrigins(draft.origins) } : {};
    const common = { description: draft.description, ...origins };
    try {
      onSaved(item
        ? await api.patch<StoredValueMetadata>(`/stored-values/${item.id}`, { ...common, revision: item.revision, ...((!secret || draft.value !== '') && { value: draft.value }) })
        : await api.post<StoredValueMetadata>('/stored-values', { ...common, name: draft.name, kind: draft.kind, value: draft.value }));
    } catch (error) {
      const code = error instanceof ApiError ? error.code : undefined;
      if (code === 'STORED_VALUE_NAME_CONFLICT') setErrors({ name: errorMessage(error) });
      else if (code === 'STORED_VALUE_ORIGIN_INVALID') setErrors({ origins: 'Um destes endereços não é público ou não responde em https.' });
      else setFailure({ message: errorMessage(error), stale: code === 'STORED_VALUE_REVISION_CONFLICT' });
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <h2 className="text-[16px] leading-6 text-[var(--title)] [overflow-wrap:anywhere]">{item ? <>Editar <span className="font-mono font-semibold">{item.name}</span></> : 'Novo valor'}</h2>
      {!item && (
        <>
          {/* Trocar para variável limpa o valor: um segredo já colado não pode ficar visível. */}
          <Segment label="Tipo" value={draft.kind} onChange={(kind) => set(kind === 'variable' ? { kind, value: '' } : { kind })} className="mt-2 lg:bg-[var(--background)]"
            options={[{ value: 'secret', label: KIND.secret.label }, { value: 'variable', label: KIND.variable.label }]} />
          <p className="mt-2 text-[13px] leading-5">{KIND[draft.kind].hint}</p>
        </>
      )}

      <div className="mt-4 grid gap-4">
        {!item && (
          <FormField id="sv-name" label="Nome" required error={errors.name}
            hint={draft.name ? <>Nos endpoints, use <code className="font-mono text-[12px] text-[var(--title)] [overflow-wrap:anywhere]">{reference(draft.kind, draft.name)}</code></> : 'Exemplo: STRIPE_API_KEY'}>
            <Input value={draft.name} maxLength={64} autoFocus autoComplete="off" spellCheck={false} className={`${FIELD} font-mono`} onChange={(e) => set({ name: toName(e.target.value) })} />
          </FormField>
        )}
        {!item && !secret && looksSecret(draft.name) && (
          <p role="status" className="flex flex-wrap items-center justify-between gap-x-3 rounded-[var(--radius-control)] bg-[var(--surface-muted)] px-3 py-1 lg:bg-[var(--background)] text-[13px] text-[var(--title)]">
            <span className="min-w-0 flex-1 basis-48">Esse nome parece de senha ou token, e variáveis ficam visíveis.</span>
            <Button type="button" variant="link" className="min-h-8" onClick={() => set({ kind: 'secret' })}>Usar segredo</Button>
          </p>
        )}
        <FormField id="sv-value" label={item && secret ? 'Novo valor' : 'Valor'} required={!item && secret} error={errors.value} hint={item && secret ? 'Deixe vazio para manter o atual.' : undefined}>
          {(control) => (
            <div className="relative">
              <Input {...control} type={secret && !visible ? 'password' : 'text'} value={draft.value} maxLength={8192} autoComplete="new-password" spellCheck={false} autoFocus={Boolean(item)}
                className={`${FIELD} font-mono ${secret ? 'pr-11' : ''}`} onChange={(e) => set({ value: e.target.value })} />
              {secret && (
                <IconButton type="button" aria-label={visible ? 'Esconder valor' : 'Mostrar valor'} aria-pressed={visible} className="absolute right-1 top-1 min-h-0!" onClick={() => setVisible((v) => !v)}>
                  {visible ? <EyeOff /> : <Eye />}
                </IconButton>
              )}
            </div>
          )}
        </FormField>
        {secret && (
          <FormField id="sv-origins" label="Enviar só para estes endereços, um por linha" required error={errors.origins}>
            <Textarea rows={2} value={draft.origins} placeholder="https://api.exemplo.com" spellCheck={false} className="min-h-16 font-mono" onChange={(e) => set({ origins: e.target.value })} />
          </FormField>
        )}
        <FormField id="sv-description" label="Descrição" optional hint="Aparece na lista. Não coloque senhas aqui.">
          <Textarea rows={2} value={draft.description} maxLength={500} className="min-h-16" onChange={(e) => set({ description: e.target.value })} />
        </FormField>
      </div>

      {failure && <ErrorState message={failure.message} className="mt-4" />}
      {failure?.stale && <Button type="button" variant="outline" className="mt-2" onClick={onReload}>Abrir a versão atual</Button>}
      <DetailActions>
        <Button type="submit" loading={saving} disabled={Boolean(item) && !dirty}>{item ? 'Salvar' : `Criar ${KIND[draft.kind].label.toLowerCase()}`}</Button>
        <Button type="button" variant="ghost" disabled={saving} onClick={onCancel}>Cancelar</Button>
      </DetailActions>
    </form>
  );
}
