'use client';

import Link from 'next/link';
import { useState } from 'react';
import { MailCheck } from 'lucide-react';
import { AuthLayout } from '@/components/auth/auth-layout';
import { AuthField, FormAlert, SubmitButton } from '@/components/auth/auth-field';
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
      <AuthLayout title="Confira seu email" description={<>Enviamos um link de confirmação para <strong className="text-[var(--title)]">{form.email}</strong>. Ele vale por 24 horas.</>}>
        <div className="grid place-items-center rounded-[var(--radius-card)] border border-[var(--border)] px-6 py-8 text-center">
          <MailCheck className="h-8 w-8 text-[var(--accent)]" aria-hidden="true" />
          <p className="mt-3 text-[13.5px] text-[var(--muted)]">Não chegou? Veja o spam ou tente entrar para reenviar o link.</p>
          <Link href="/login" className="mt-4 text-[13.5px] font-medium text-[var(--accent)] hover:underline">
            Ir para o login
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Crie sua conta"
      description="Grátis. Você conecta o primeiro MCP em menos de um minuto."
      footer={
        <>
          Já tem conta?{' '}
          <Link href="/login" className="font-medium text-[var(--accent)] hover:underline">
            Entrar
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="grid gap-5" noValidate>
        {error && !Object.keys(fields).length && <FormAlert>{error}</FormAlert>}
        <AuthField id="name" label="Nome" autoComplete="name" required value={form.name} onChange={set('name')} error={fields.name} />
        <AuthField id="email" label="Email" type="email" autoComplete="email" required value={form.email} onChange={set('email')} error={fields.email} placeholder="voce@empresa.com" />
        <AuthField
          id="password"
          label="Senha"
          type="password"
          showToggle
          autoComplete="new-password"
          required
          minLength={10}
          value={form.password}
          onChange={set('password')}
          error={fields.password}
        />
        <p className="-mt-3 text-[12.5px] text-[var(--muted)]">Mínimo de 10 caracteres.</p>
        <SubmitButton loading={loading}>Criar conta</SubmitButton>
      </form>
    </AuthLayout>
  );
}
