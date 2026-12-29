'use client';

import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AuthLayout } from '@/components/auth/auth-layout';
import { AuthField, FormAlert, SubmitButton } from '@/components/auth/auth-field';
import { Checkbox } from '@/components/ui/checkbox';
import { api, errorMessage } from '@/lib/api';
import { safeNext } from '@/lib/auth';

function MfaForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [remember, setRemember] = useState(true);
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
    <form onSubmit={submit} className="grid gap-5" noValidate>
      {error && <FormAlert>{error}</FormAlert>}
      <AuthField
        key={recovery ? 'recovery' : 'totp'}
        id="code"
        label={recovery ? 'Código de recuperação' : 'Código de 6 dígitos do app'}
        inputMode={recovery ? 'text' : 'numeric'}
        autoComplete="one-time-code"
        autoFocus
        required
        value={code}
        onChange={(e) => setCode(e.target.value)}
        className="code-block tracking-[0.2em]"
        aside={
          <button type="button" onClick={() => { setRecovery((v) => !v); setCode(''); setError(null); }} className="cursor-pointer text-[12.5px] font-medium text-[var(--accent-strong)] hover:underline">
            {recovery ? 'Usar o app autenticador' : 'Usar código de recuperação'}
          </button>
        }
      />
      <label className="flex cursor-pointer items-start gap-2.5 text-[13px] text-[var(--text)]">
        <Checkbox checked={remember} onCheckedChange={(v) => setRemember(v === true)} className="mt-0.5" />
        <span>
          Lembrar este computador por 30 dias
          <span className="block text-[12px] text-[var(--muted)]">Não marque em computador compartilhado.</span>
        </span>
      </label>
      <SubmitButton loading={loading}>Verificar</SubmitButton>
    </form>
  );
}

export default function MfaPage() {
  return (
    <AuthLayout title="Verificação em duas etapas">
      <Suspense>
        <MfaForm />
      </Suspense>
    </AuthLayout>
  );
}
