'use client';

import Link from 'next/link';
import { useState } from 'react';
import { AuthLayout } from '@/components/auth/auth-layout';
import { AuthField, FormAlert, SubmitButton } from '@/components/auth/auth-field';
import { api, errorMessage, fieldErrors } from '@/lib/api';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setFields({});
    try {
      await api.post('/auth/password/forgot', { email });
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
      setFields(fieldErrors(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title="Redefinir senha"
      description="Informe o email da conta. Se ele existir, enviamos um link que vale por 1 hora."
      footer={
        <Link href="/login" className="font-medium text-[var(--accent)] hover:underline">
          Voltar para o login
        </Link>
      }
    >
      {sent ? (
        <FormAlert tone="success">Se houver uma conta com esse email, o link já está a caminho.</FormAlert>
      ) : (
        <form onSubmit={submit} className="grid gap-5" noValidate>
          {error && !fields.email && <FormAlert>{error}</FormAlert>}
          <AuthField id="email" label="Email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} error={fields.email} />
          <SubmitButton loading={loading}>Enviar link</SubmitButton>
        </form>
      )}
    </AuthLayout>
  );
}
