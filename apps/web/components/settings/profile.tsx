'use client';

import { useState } from 'react';
import { toast } from 'react-toastify';
import { Setting, fieldsGrid } from '@/components/settings/section';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Segment } from '@/components/ui/segment';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useAuth, useMe } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import type { Me } from '@/lib/types';

export function ProfileForm() {
  const me = useMe();
  const { setUser } = useAuth();
  const [name, setName] = useState(me.name);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const saved = await api.patch<Partial<Me>>('/account', { name });
      const next = saved.name ?? name;
      setUser({ ...me, name: next });
      setName(next);
      toast.success('Perfil salvo.');
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    }
    setSaving(false);
  }

  return (
    <Setting title="Você">
      <form onSubmit={save} noValidate>
        <div className={fieldsGrid}>
          <FormField id="name" label="Nome" required error={errors.name}>
            <Input className="h-10" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
          <FormField id="email" label="Email" hint="Para trocar o email, fale com o suporte.">
            <Input className="h-10" value={me.email} readOnly />
          </FormField>
        </div>
        <Button type="submit" loading={saving} disabled={name.trim() === me.name} className="mt-4 pointer-coarse:h-10">Salvar</Button>
      </form>
    </Setting>
  );
}

const THEMES = [{ value: 'light', label: 'Claro' }, { value: 'dark', label: 'Escuro' }] as const;

export function Appearance() {
  const { theme, setTheme } = useTheme();
  return <Setting title="Aparência" description="Vale só neste aparelho." action={<Segment label="Aparência" options={THEMES} value={theme} onChange={setTheme} />} />;
}
