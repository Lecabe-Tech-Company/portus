'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AuthLayout } from '@/components/auth/auth-layout';
import { AuthField, FormAlert, SubmitButton } from '@/components/auth/auth-field';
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
  const [resendStatus, setResendStatus] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setFields({});
    setUnverified(false);
    setResendStatus('idle');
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

  async function resend() {
    setResendStatus('sending');
    try {
      await api.post('/auth/resend-verification', { email });
      setResendStatus('sent');
      setError(null);
    } catch (err) {
      setResendStatus('idle');
      setError(errorMessage(err));
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-5" noValidate>
      {params.get('verified') && <FormAlert tone="success">Email confirmado. Agora é só entrar.</FormAlert>}
      {params.get('reset') && <FormAlert tone="success">Senha redefinida. Entre com a nova senha.</FormAlert>}
      {resendStatus === 'sent' && <FormAlert tone="success">Confira seu email para confirmar a conta.</FormAlert>}
      {error && (
        <FormAlert>
          {error}
          {unverified && (
            <button type="button" disabled={resendStatus === 'sending'} onClick={resend} className="ml-1 rounded-sm font-medium underline underline-offset-2">
              {resendStatus === 'sending' ? 'Reenviando…' : 'Reenviar link'}
            </button>
          )}
        </FormAlert>
      )}
      <AuthField id="email" label="Email" type="email" autoComplete="email" required value={email} disabled={resendStatus === 'sending'} onChange={(e) => { setEmail(e.target.value); setUnverified(false); setResendStatus('idle'); setError(null); }} error={fields.email} placeholder="voce@empresa.com" />
      <AuthField
        id="password"
        label="Senha"
        type="password"
        showToggle
        autoComplete="current-password"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={fields.password}
        aside={
          <Link href="/forgot-password" className="text-[12.5px] font-medium text-[var(--accent-strong)] hover:underline">
            Esqueci a senha
          </Link>
        }
      />
      <SubmitButton loading={loading || resendStatus === 'sending'}>Entrar</SubmitButton>
    </form>
  );
}

export default function LoginPage() {
  return (
    <AuthLayout
      title="Entrar no Plugway"
      footer={
        <>
          Novo no Plugway?{' '}
          <Link href="/register" className="font-medium text-[var(--accent-strong)] hover:underline">
            Criar conta
          </Link>
        </>
      }
    >
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthLayout>
  );
}
