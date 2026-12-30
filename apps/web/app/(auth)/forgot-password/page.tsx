'use client';

import { useState } from 'react';
import { MailCheck } from 'lucide-react';
import { AuthField, FormAlert, SubmitButton } from '@/components/auth/auth-field';
import { AuthLayout, AuthLink } from '@/components/auth/auth-layout';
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

  if (sent) {
    return (
      <AuthLayout icon={MailCheck} title="Confira seu email"
        description={<span role="status">Se <strong className="font-semibold text-[var(--title)]">{email}</strong> tiver uma conta, você recebe um link que vale por uma hora.</span>}
        footer={<AuthLink href="/login">Voltar para a entrada</AuthLink>}
      />
    );
  }

  return (
    <AuthLayout title="Recupere o acesso" description="Informe o email da conta para receber um link e criar outra senha." footer={<>Lembrou? <AuthLink href="/login">Voltar para a entrada</AuthLink></>}>
      <form onSubmit={submit} className="grid gap-4" noValidate>
        {error && !fields.email && <FormAlert>{error}</FormAlert>}
        <AuthField id="email" label="Email" type="email" autoComplete="email" focusFirst required value={email} onChange={(e) => setEmail(e.target.value)} error={fields.email} placeholder="voce@empresa.com" />
        <SubmitButton loading={loading}>Enviar link</SubmitButton>
      </form>
    </AuthLayout>
  );
}
