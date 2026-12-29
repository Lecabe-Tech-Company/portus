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
        'inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-[12px] font-medium transition-colors',
        tone === 'dark'
          ? 'border-white/20 bg-white/10 text-[#F4F1EC] hover:bg-white/20'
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
    <div className={cn('relative overflow-hidden rounded-[var(--radius-card)] border border-transparent bg-[#22211F] [[data-theme=dark]_&]:bg-[#3A3733]', className)}>
      <div className="absolute right-2 top-2">
        <CopyButton value={code} tone="dark" />
      </div>
      {/* Quebra só visual (sem scroll horizontal); o botão copia o texto original, sem quebras. */}
      <pre className="code-block whitespace-pre-wrap [overflow-wrap:anywhere] p-4 pr-28 text-[#F4F1EC]">
        <code>{code}</code>
      </pre>
    </div>
  );
}
