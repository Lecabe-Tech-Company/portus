'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AuthLayout } from '@/components/auth/auth-layout';
import { FormAlert } from '@/components/auth/auth-field';
import { api, errorMessage } from '@/lib/api';

function Verify() {
  const router = useRouter();
  const token = useSearchParams().get('token');
  const [error, setError] = useState<string | null>(null);
  const once = useRef(false);

  useEffect(() => {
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

  if (!error) return <p className="text-[14px] text-[var(--muted)]" role="status">Confirmando…</p>;
  return (
    <div className="grid gap-4">
      <FormAlert>{error}</FormAlert>
      <Link href="/login" className="text-[13.5px] font-medium text-[var(--accent-strong)] hover:underline">
        Entrar e pedir um novo link
      </Link>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <AuthLayout title="Confirmando seu email">
      <Suspense>
        <Verify />
      </Suspense>
    </AuthLayout>
  );
}
