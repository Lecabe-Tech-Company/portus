'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AuthField, FormAlert, SubmitButton, linkButton } from '@/components/auth/auth-field';
import { AuthLayout, AuthLink } from '@/components/auth/auth-layout';
import { Checkbox } from '@/components/ui/checkbox';
import { api, errorMessage } from '@/lib/api';
import { safeNext } from '@/lib/auth';

function MfaForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await api.post('/auth/mfa/verify', { code, remember });
      router.replace(next);
    } catch (err) {
      setError(errorMessage(err));
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-4" noValidate>
      {error && <FormAlert>{error}</FormAlert>}
      <AuthField
        key={recovery ? 'recovery' : 'totp'}
        id="code"
        label={recovery ? 'Código de recuperação' : 'Código de 6 números'}
        hint={recovery ? 'Cada código de recuperação vale uma vez.' : 'Copie do seu aplicativo de autenticação.'}
        inputMode={recovery ? 'text' : 'numeric'}
        autoComplete="one-time-code"
        focusFirst
        required
        value={code}
        onChange={(e) => setCode(e.target.value)}
        className="code-block h-14 tracking-[0.2em] sm:text-[20px]"
      />
      <label className="flex min-h-10 items-start gap-3 text-[14px]">
        <Checkbox checked={remember} onCheckedChange={(v) => setRemember(v === true)} className="mt-px" />
        <span>
          Lembrar este computador por 30 dias
          <span className="block text-[13px] text-[var(--muted)]">Não marque em computador compartilhado.</span>
        </span>
      </label>
      <SubmitButton loading={loading}>Confirmar</SubmitButton>
      <button type="button" onClick={() => { setRecovery((v) => !v); setCode(''); setError(null); }} className={`${linkButton} min-h-10 justify-self-start text-[14px]`}>
        {recovery ? 'Usar o aplicativo de autenticação' : 'Usar código de recuperação'}
      </button>
    </form>
  );
}

export default function MfaPage() {
  return (
    <AuthLayout title="Digite o código" footer={<>Não é você? <AuthLink href="/login">Voltar para a entrada</AuthLink></>}>
      <Suspense>
        <MfaForm />
      </Suspense>
    </AuthLayout>
  );
}
