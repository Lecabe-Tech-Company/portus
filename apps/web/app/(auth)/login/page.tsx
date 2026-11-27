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
  const [resent, setResent] = useState(false);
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

  async function resend() {
    await api.post('/auth/resend-verification', { email }).catch(() => undefined);
    setResent(true);
  }

  return (
    <form onSubmit={submit} className="grid gap-5" noValidate>
      {params.get('verified') && <FormAlert tone="success">Email confirmado. Agora é só entrar.</FormAlert>}
      {params.get('reset') && <FormAlert tone="success">Senha redefinida. Entre com a nova senha.</FormAlert>}
      {error && (
        <FormAlert>
          {error}
          {unverified && (
            <>
              {' '}
              {resent ? (
                'Enviamos um novo link.'
              ) : (
                <button type="button" onClick={resend} className="cursor-pointer font-medium underline underline-offset-2">
                  Reenviar link
                </button>
              )}
            </>
          )}
        </FormAlert>
      )}
      <AuthField id="email" label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={fields.email} placeholder="voce@empresa.com" />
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
          <Link href="/forgot-password" className="text-[12.5px] font-medium text-[var(--accent)] hover:underline">
            Esqueci a senha
          </Link>
        }
      />
      <SubmitButton loading={loading}>Entrar</SubmitButton>
    </form>
  );
}

export default function LoginPage() {
  return (
    <AuthLayout
      title="Bem-vindo de volta"
      description="Entre para gerenciar seus MCPs e credenciais."
      footer={
        <>
          Novo no Plugway?{' '}
          <Link href="/register" className="font-medium text-[var(--accent)] hover:underline">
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
