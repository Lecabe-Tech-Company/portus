'use client';

import { useEffect, useState } from 'react';
import { linkButton } from '@/components/auth/auth-field';
import { api, errorMessage } from '@/lib/api';
import { cn } from '@/lib/utils';

/** O servidor aceita poucos reenvios por hora: a espera evita gastar todos em cliques seguidos. */
const WAIT_SECONDS = 30;

/** Pede outro link de confirmação e diz, no mesmo lugar, o que aconteceu. */
export function ResendVerification({ email, startWaiting = false, className }: { email: string; startWaiting?: boolean; className?: string }) {
  const [wait, setWait] = useState(startWaiting ? WAIT_SECONDS : 0);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!wait) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function resend() {
    setSending(true);
    setMessage('');
    try {
      await api.post('/auth/resend-verification', { email });
      setMessage('Enviamos outro link. Confira seu email.');
      setWait(WAIT_SECONDS);
    } catch (err) {
      setMessage(errorMessage(err));
    }
    setSending(false);
  }

  return (
    <span className={cn('grid justify-items-start gap-1', className)}>
      <button type="button" onClick={resend} disabled={sending || wait > 0} className={cn(linkButton, 'tabular min-h-10 text-left')}>
        {sending ? 'Reenviando…' : wait ? `Reenviar link em ${wait} s` : 'Reenviar link'}
      </button>
      <span role="status" className="text-[13px] empty:hidden">{message}</span>
    </span>
  );
}
