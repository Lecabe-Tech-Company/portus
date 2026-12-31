'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { MailCheck, MailX } from 'lucide-react';
import { FormAlert } from '@/components/auth/auth-field';
import { AuthLayout, AuthLink } from '@/components/auth/auth-layout';
import { Pending } from '@/components/ui/skeleton';
import { api, errorMessage } from '@/lib/api';

function Verify() {
  const router = useRouter();
  const token = useSearchParams().get('token');
  const [error, setError] = useState<string | null>(null);
  const once = useRef(false);

  useEffect(() => {
    // O link vale uma vez: em desenvolvimento o efeito roda em dobro e gastaria o código.
    if (once.current) return;
    once.current = true;
    if (!token) {
      setError('Link incompleto. Abra o link do email de novo.');
      return;
    }
    api
      .post('/auth/verify-email', { token })
      .then(() => router.replace('/login?verified=1'))
      .catch((err) => setError(errorMessage(err)));
  }, [token, router]);

  if (!error) {
    return <AuthLayout icon={MailCheck} title="Confirmando seu email"><Pending label="Leva só um instante" /></AuthLayout>;
  }
  return (
    <AuthLayout icon={MailX} title="O link não funcionou" footer={<AuthLink href="/login">Entrar e pedir outro link</AuthLink>}>
      <FormAlert>{error}</FormAlert>
    </AuthLayout>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <Verify />
    </Suspense>
  );
}
