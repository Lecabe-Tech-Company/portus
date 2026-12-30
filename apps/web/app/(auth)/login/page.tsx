'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AuthField, FormAlert, SubmitButton } from '@/components/auth/auth-field';
import { AuthLayout, AuthLink } from '@/components/auth/auth-layout';
import { ResendVerification } from '@/components/auth/resend-verification';
import { ApiError, api, errorMessage, fieldErrors } from '@/lib/api';
import { safeNext } from '@/lib/auth';

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [unverified, setUnverified] = useState(false);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setFields({});
    setUnverified(false);
    try {
      const res = await api.post<{ mfaRequired: boolean }>('/auth/login', { email, password });
      router.replace(res.mfaRequired ? `/mfa?next=${encodeURIComponent(next)}` : next);
    } catch (err) {
      setUnverified(err instanceof ApiError && err.code === 'email_unverified');
      setError(errorMessage(err));
      setFields(fieldErrors(err));
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      {params.get('verified') && !error && <FormAlert tone="success">Email confirmado. Agora é só entrar.</FormAlert>}
      {params.get('reset') && !error && <FormAlert tone="success">Senha redefinida. Entre com a nova senha.</FormAlert>}
      {error && (
        <FormAlert>
          {error}
          {unverified && <ResendVerification email={email} />}
        </FormAlert>
      )}
      <AuthField id="email" label="Email" type="email" autoComplete="email" focusFirst required value={email} error={fields.email} placeholder="voce@empresa.com"
        onChange={(e) => { setEmail(e.target.value); setUnverified(false); setError(null); }} />
      <AuthField id="password" label="Senha" type="password" autoComplete="current-password" required value={password} error={fields.password} onChange={(e) => setPassword(e.target.value)} />
      <SubmitButton loading={loading}>Entrar</SubmitButton>
      <span><AuthLink href="/forgot-password">Esqueci a senha</AuthLink></span>
    </form>
  );
}

export default function LoginPage() {
  return (
    <AuthLayout title="Entre no Plugway" footer={<>Ainda não tem conta? <AuthLink href="/register">Criar conta</AuthLink></>}>
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthLayout>
  );
}
