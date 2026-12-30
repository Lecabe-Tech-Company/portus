'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** Bloco com título do painel de detalhe. */
export function DetailSection({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-6">
      <div className="mb-1 flex min-h-6 flex-wrap items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold leading-5 text-[var(--title)]">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Linhas separadas por um traço fino, na cor que aparece sobre o painel. */
export function DetailLines({ className, children }: { className?: string; children: ReactNode }) {
  return <ul className={cn('text-[13px] text-[var(--title)] [&>li]:border-t [&>li]:border-[var(--selected)]', className)}>{children}</ul>;
}

/** Ações do fim do painel. No computador ficam presas embaixo quando o conteúdo rola. */
export function DetailActions({ children }: { children: ReactNode }) {
  return (
    <div className="mt-6 flex flex-wrap items-center gap-2 lg:sticky lg:-bottom-6 lg:z-10 lg:-mx-6 lg:-mb-6 lg:mt-2 lg:bg-[var(--tile)] lg:px-6 lg:pb-6 lg:pt-4 max-lg:[&>button]:h-10">
      {children}
    </div>
  );
}

/** Ação destrutiva que se explica e pede confirmação no próprio painel. `children` são as ações ao lado, que somem durante a pergunta. */
export function ConfirmInPlace({ label, confirmLabel, consequence, onConfirm, children }: {
  label: string;
  confirmLabel: string;
  consequence: string;
  onConfirm: () => Promise<void>;
  children?: ReactNode;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const cancel = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);

  // O foco acompanha a pergunta e volta ao botão de origem.
  useEffect(() => {
    if (asking) cancel.current?.focus();
    else if (wasAsking.current) trigger.current?.focus();
    wasAsking.current = asking;
  }, [asking]);

  async function confirm() {
    setBusy(true);
    try { await onConfirm(); } finally { setBusy(false); setAsking(false); }
  }

  if (!asking) {
    return (
      <DetailActions>
        {children}
        <Button ref={trigger} type="button" variant="ghost" className="text-[var(--accent-strong)]" onClick={() => setAsking(true)}>{label}</Button>
      </DetailActions>
    );
  }
  return (
    <DetailActions>
      <p role="alert" className="w-full text-[13px] leading-5 text-[var(--title)]">{consequence}</p>
      <Button ref={cancel} type="button" variant="outline" disabled={busy} onClick={() => setAsking(false)}>Cancelar</Button>
      <Button type="button" variant="destructive" loading={busy} onClick={confirm}>{confirmLabel}</Button>
    </DetailActions>
  );
}
