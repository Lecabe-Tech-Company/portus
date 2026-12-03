'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';

export function CopyButton({ value, label = 'Copiar', className, tone = 'light' }: { value: string; label?: string; className?: string; tone?: 'light' | 'dark' }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setDone(true);
        setTimeout(() => setDone(false), 1600);
      }}
      className={cn(
        'inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]',
        tone === 'dark'
          ? 'border-[#F2E6D6]/20 bg-[#F2E6D6]/10 text-[#F2E6D6] hover:bg-[#F2E6D6]/18 hover:text-white'
          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)]',
        className,
      )}
      aria-label={done ? 'Copiado' : label}
    >
      {done ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
      <span aria-live="polite">{done ? 'Copiado' : label}</span>
    </button>
  );
}

/** Bloco de código escuro Deep Forest com botão de copiar. */
export function CodeBlock({ code, className }: { code: string; className?: string }) {
  return (
    <div className={cn('relative overflow-hidden rounded-[var(--radius-card)] border border-[#1E4B47] bg-[#0A2523]', className)}>
      <div className="absolute right-2 top-2">
        <CopyButton value={code} tone="dark" />
      </div>
      {/* Quebra só visual (sem scroll horizontal); o botão copia o texto original, sem quebras. */}
      <pre className="code-block whitespace-pre-wrap [overflow-wrap:anywhere] p-4 pr-28 text-[#F2E6D6]">
        <code>{code}</code>
      </pre>
    </div>
  );
}
