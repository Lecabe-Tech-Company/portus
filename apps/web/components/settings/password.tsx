'use client';

import { useState } from 'react';
import { toast } from 'react-toastify';
import { Setting, fieldsGrid } from '@/components/settings/section';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { api, errorMessage, fieldErrors } from '@/lib/api';

const EMPTY = { currentPassword: '', newPassword: '' };

export function PasswordSetting() {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function toggle() {
    setOpen(!open);
    setForm(EMPTY);
    setErrors({});
    setError(null);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    setError(null);
    try {
      await api.post('/auth/password/change', form);
      toast.success('Senha trocada. As outras sessões foram encerradas.');
      setOpen(false);
      setForm(EMPTY);
    } catch (err) {
      const fields = fieldErrors(err);
      setErrors(fields);
      // Senha atual errada volta sem campo: o aviso fica junto dela.
      if (!Object.keys(fields).length) setError(errorMessage(err));
    }
    setSaving(false);
  }

  return (
    <Setting title="Senha" description="Ao trocar, você sai dos outros aparelhos."
      action={<Button type="button" variant="outline" aria-expanded={open} onClick={toggle} className="pointer-coarse:h-10">{open ? 'Cancelar' : 'Trocar senha'}</Button>}>
      {open && (
        <form onSubmit={save} noValidate className="motion-safe:animate-[fade-in_160ms_ease-out]">
          <div className={fieldsGrid}>
            <FormField id="cur" label="Senha atual" required error={errors.currentPassword ?? error}>
              <Input className="h-10" type="password" autoComplete="current-password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} />
            </FormField>
            <FormField id="new" label="Nova senha" required hint="Pelo menos 10 caracteres." error={errors.newPassword}>
              <Input className="h-10" type="password" autoComplete="new-password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} />
            </FormField>
          </div>
          <Button type="submit" loading={saving} className="mt-4 pointer-coarse:h-10">Salvar senha</Button>
        </form>
      )}
    </Setting>
  );
}
