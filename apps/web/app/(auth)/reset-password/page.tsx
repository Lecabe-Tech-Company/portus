'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AuthLayout } from '@/components/auth/auth-layout';
import { AuthField, FormAlert, SubmitButton } from '@/components/auth/auth-field';
import { api, errorMessage, fieldErrors } from '@/lib/api';

function ResetForm() {
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setFields({});
    try {
      await api.post('/auth/password/reset', { token, password });
      router.replace('/login?reset=1');
    } catch (err) {
      setError(errorMessage(err));
      setFields(fieldErrors(err));
      setLoading(false);
    }
  }

  if (!token) return <FormAlert>O link está incompleto. <Link className="font-medium underline" href="/forgot-password">Pedir outro link</Link></FormAlert>;

  return (
    <form onSubmit={submit} className="grid gap-5" noValidate>
      {error && !fields.password && <FormAlert>{error} <Link className="font-medium underline" href="/forgot-password">Pedir outro link</Link></FormAlert>}
      <AuthField
        id="password"
        label="Nova senha"
        type="password"
        showToggle
        autoComplete="new-password"
        required
        minLength={10}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={fields.password}
      />
      <p className="-mt-3 text-[12.5px] text-[var(--muted)]">Mínimo de 10 caracteres. Todas as sessões abertas serão encerradas.</p>
      <SubmitButton loading={loading}>Salvar nova senha</SubmitButton>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthLayout title="Escolha uma nova senha">
      <Suspense>
        <ResetForm />
      </Suspense>
    </AuthLayout>
  );
}
