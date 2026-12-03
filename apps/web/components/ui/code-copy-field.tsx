'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { toast } from 'react-toastify';
import { cn } from '@/lib/utils';

/**
 * Campo monospace compacto com botão clipboard de 1 clique.
 * Ideal para referências {{secrets.NOME}}, {{variables.NOME}}, slugs e tokens.
 */
export function CodeCopyField({
  value,
  ariaLabel,
  className,
  truncate = true,
}: {
  value: string;
  ariaLabel?: string;
  className?: string;
  truncate?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  async function copy(e: React.MouseEvent) {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error('Não foi possível copiar para a área de transferência.');
    }
  }

  return (
    <div
      className={cn(
        'inline-flex max-w-full items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-muted)] px-2 py-1 text-[12px] text-[var(--title)]',
        className,
      )}
    >
      <code
        className={cn('code-block min-w-0 select-all text-[11.5px] leading-4 text-[var(--title)]', truncate ? 'truncate' : '[overflow-wrap:anywhere]')}
        title={value}
      >
        {value}
      </code>
      <button
        type="button"
        onClick={copy}
        aria-label={ariaLabel ?? `Copiar ${value}`}
        title={copied ? 'Copiado!' : 'Copiar'}
        className={cn(
          'grid size-5 shrink-0 cursor-pointer place-items-center rounded text-[var(--muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--title)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]',
          copied && 'text-[var(--positive)]',
        )}
      >
        {copied ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
      </button>
    </div>
  );
}
