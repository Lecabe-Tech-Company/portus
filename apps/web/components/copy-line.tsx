'use client';

import { useEffect, useRef, useState } from 'react';
import { Breakable } from '@/components/breakable';
import { Button } from '@/components/ui/button';

/** Texto para copiar com o botão ao lado. Se o navegador negar, o texto fica selecionado para copiar à mão. */
export function CopyLine({ value, label, primary = false, onCopied }: { value: string; label: string; primary?: boolean; onCopied?: () => void }) {
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle');
  const code = useRef<HTMLElement>(null);
  useEffect(() => {
    if (state !== 'done') return;
    const timer = setTimeout(() => setState('idle'), 1600);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setState('done');
      onCopied?.();
    } catch {
      if (code.current) window.getSelection()?.selectAllChildren(code.current);
      setState('failed');
    }
  }

  return (
    <div className="flex items-center gap-2 rounded-[var(--radius-control)] bg-[var(--surface-muted)] py-1 lg:bg-[var(--background)] pl-3 pr-1">
      <code ref={code} onCopy={onCopied} className="min-w-0 flex-1 select-all py-1 font-mono text-[12px] leading-5 text-[var(--title)] [overflow-wrap:anywhere]"><Breakable text={value} /></code>
      <Button type="button" variant={primary ? 'default' : 'outline'} aria-label={state === 'idle' ? label : undefined} onClick={copy} className="shrink-0 self-start max-lg:h-10">
        <span aria-live="polite">{state === 'done' ? 'Copiado' : state === 'failed' ? 'Copie à mão' : 'Copiar'}</span>
      </Button>
    </div>
  );
}
