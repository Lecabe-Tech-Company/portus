'use client';

import { useState } from 'react';
import { MailCheck } from 'lucide-react';
import { AuthField, FormAlert, NewPasswordField, SubmitButton, linkButton } from '@/components/auth/auth-field';
import { AuthLayout, AuthLink } from '@/components/auth/auth-layout';
import { ResendVerification } from '@/components/auth/resend-verification';
import { api, errorMessage, fieldErrors } from '@/lib/api';

export default function RegisterPage() {
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setFields({});
    try {
      await api.post('/auth/register', form);
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
      setFields(fieldErrors(err));
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <AuthLayout
        icon={MailCheck}
        title="Abra seu email"
        description={<span role="status">Enviamos um link de confirmação para <strong className="font-semibold text-[var(--title)]">{form.email}</strong>. Ele vale por 24 horas.</span>}
        footer={<>Email errado? <button type="button" onClick={() => setDone(false)} className={`${linkButton} min-h-10 text-[14px]`}>Corrigir</button></>}
      >
        <p className="text-[14px] text-[var(--muted)]">Não chegou? Veja o spam ou peça outro link.</p>
        <div className="mt-4 flex flex-wrap items-start gap-x-6">
          <AuthLink href="/login">Ir para a entrada</AuthLink>
          <ResendVerification email={form.email} startWaiting />
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Crie sua conta" footer={<>Já tem conta? <AuthLink href="/login">Entrar</AuthLink></>}>
      <form onSubmit={submit} className="grid gap-4" noValidate>
        {error && !Object.keys(fields).length && <FormAlert>{error}</FormAlert>}
        <AuthField id="name" label="Nome" autoComplete="name" focusFirst required value={form.name} onChange={set('name')} error={fields.name} />
        <AuthField id="email" label="Email" type="email" autoComplete="email" required value={form.email} onChange={set('email')} error={fields.email} placeholder="voce@empresa.com" />
        <NewPasswordField id="password" label="Senha" value={form.password} onChange={set('password')} error={fields.password} />
        <SubmitButton loading={loading}>Criar conta</SubmitButton>
      </form>
    </AuthLayout>
  );
}
