'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { FormAlert, NewPasswordField, SubmitButton } from '@/components/auth/auth-field';
import { AuthLayout, AuthLink } from '@/components/auth/auth-layout';
import { api, errorMessage, fieldErrors } from '@/lib/api';

function ResetForm() {
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(token ? null : 'O link está incompleto. Abra o link do email de novo ou peça outro.');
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

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      {error && !fields.password && <FormAlert>{error}</FormAlert>}
      {error && !fields.password && <span><AuthLink href="/forgot-password">Pedir outro link</AuthLink></span>}
      {token && (
        <>
          <NewPasswordField id="password" label="Nova senha" focusFirst value={password} onChange={(e) => setPassword(e.target.value)} error={fields.password} />
          <SubmitButton loading={loading}>Salvar senha</SubmitButton>
        </>
      )}
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <AuthLayout title="Crie outra senha" description="Ao salvar, todas as sessões abertas são encerradas." footer={<AuthLink href="/login">Voltar para a entrada</AuthLink>}>
      <Suspense>
        <ResetForm />
      </Suspense>
    </AuthLayout>
  );
}
