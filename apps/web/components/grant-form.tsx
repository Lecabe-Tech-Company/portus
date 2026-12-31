'use client';

import { useEffect, useState } from 'react';
import { AdminToolsRow } from '@/components/connections/admin-tools-row';
import { DetailActions, DetailLines, DetailSection } from '@/components/detail-panel';
import { ErrorState } from '@/components/empty-state';
import { ScopeEditor } from '@/components/scope-editor';
import { SkillAccessList } from '@/components/skill-access-list';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { Segment } from '@/components/ui/segment';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { scopePayload } from '@/lib/grant-access';
import { EXPIRY_OPTIONS, expiryPayload, inDays, isoDay, type ExpiryMode } from '@/lib/grant-expiry';
import type { Grant, GrantScopeMap, InstallationSummary } from '@/lib/types';

type Part = 'connectors' | 'skills';

/** Token novo, com nome, validade e acesso; ou o nome e a validade de uma conexão que já existe. */
export function GrantForm({ installations, grant, onDirtyChange, onCancel, onCreated, onUpdated }: {
  installations: InstallationSummary[];
  grant: Grant | null;
  onDirtyChange: (dirty: boolean) => void;
  onCancel: () => void;
  onCreated: (grant: Grant, token: string) => void;
  onUpdated: (grant: Grant) => void;
}) {
  const isAdmin = useMe().role === 'admin';
  const [start] = useState(() => ({ name: grant?.name ?? '', mode: (grant?.expiresAt ? 'date' : 'never') as ExpiryMode, day: grant?.expiresAt ? isoDay(grant.expiresAt) : '' }));
  const [name, setName] = useState(start.name);
  const [mode, setMode] = useState(start.mode);
  const [day, setDay] = useState(start.day);
  const [scope, setScope] = useState<GrantScopeMap>({});
  const [skillIds, setSkillIds] = useState<string[]>([]);
  const [allowAdminTools, setAllowAdminTools] = useState(false);
  const [part, setPart] = useState<Part>('connectors');
  const [nameError, setNameError] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const expiryChanged = mode !== start.mode || day !== start.day;
  const linked = Object.keys(scope).length;
  const dirty = name !== start.name || expiryChanged || linked > 0 || skillIds.length > 0 || allowAdminTools;
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  function changeMode(next: ExpiryMode) {
    setMode(next);
    if (next === 'date' && !day) setDay(isoDay(inDays(90)));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setNameError('Dê um nome para reconhecer depois.');
      document.getElementById('grant-name')?.focus();
      return;
    }
    setSaving(true);
    setError('');
    const expiry = expiryPayload(mode, day);
    try {
      if (grant) {
        const updated = await api.patch<Grant>(`/grants/${grant.id}`, { name, ...(expiryChanged && { expiresAt: expiry.expiresAt }) });
        onUpdated(updated);
      } else {
        const created = await api.post<{ grant: Grant; token: string }>('/grants', {
          name, skillIds, installations: scopePayload(scope, installations), expiresInDays: expiry.expiresInDays, ...(isAdmin && { allowAdminTools }),
        });
        onCreated(created.grant, created.token);
      }
    } catch (err) {
      const fields = fieldErrors(err);
      setNameError(fields.name ?? '');
      if (!fields.name) setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <h2 className="text-[16px] leading-6 text-[var(--title)] [overflow-wrap:anywhere]">{grant ? `Editar ${grant.name}` : 'Novo token'}</h2>
      {!grant && <p className="mt-1 text-[13px] leading-5">Para automações sem navegador. O agente só usa o que você ligar aqui, e dá para mudar depois.</p>}

      <div className="mt-4 grid gap-4">
        <FormField id="grant-name" label="Nome" error={nameError} required>
          <Input value={name} maxLength={80} placeholder="Ex.: n8n de produção" autoComplete="off" autoFocus className="h-10" onChange={(e) => { setName(e.target.value); setNameError(''); }} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(144px,1fr))]">
          <FormField id="grant-expiry" label="Validade">
            <SearchSelect className="w-full" value={mode} onValueChange={(next) => changeMode(next as ExpiryMode)}>
              {EXPIRY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </SearchSelect>
          </FormField>
          {mode === 'date' && (
            <FormField id="grant-expiry-day" label="Vale até">
              <Input type="date" className="h-10" value={day} min={isoDay(Date.now())} onChange={(e) => setDay(e.target.value)} />
            </FormField>
          )}
        </div>
      </div>

      {!grant && (
        <DetailSection title="O que pode usar" aside={(
          <Segment label="O que pode usar" value={part} onChange={setPart} className="lg:bg-[var(--background)]"
            options={[{ value: 'connectors', label: 'Conectores', count: linked }, { value: 'skills', label: 'Skills', count: skillIds.length }]} />
        )}>
          <div className="mt-2 [--line:var(--selected)] lg:[--segment:var(--background)]">
            {part === 'connectors' ? (
              <>
                <ScopeEditor items={installations} value={scope} onChange={setScope} />
                {isAdmin && <DetailLines><AdminToolsRow checked={allowAdminTools} onChange={setAllowAdminTools} /></DetailLines>}
              </>
            ) : <SkillAccessList selected={skillIds} onChange={setSkillIds} />}
          </div>
        </DetailSection>
      )}

      {error && <ErrorState message={error} className="mt-4" />}
      <DetailActions>
        <Button type="submit" loading={saving} disabled={Boolean(grant) && !dirty}>{grant ? 'Salvar' : 'Criar token'}</Button>
        <Button type="button" variant="ghost" disabled={saving} onClick={onCancel}>Cancelar</Button>
      </DetailActions>
    </form>
  );
}
