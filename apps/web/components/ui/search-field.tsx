'use client';

import { useEffect, useRef } from 'react';
import { Search } from 'lucide-react';
import { controlClasses } from '@/components/ui/input';
import { cn } from '@/lib/utils';

export const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && Boolean(target.closest('input, textarea, select, [contenteditable]'));

/** Busca da página. `shortcut` liga a tecla "/" a este campo; use em um só por tela. */
export function SearchField({ label, value, onChange, shortcut = false, className }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  shortcut?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!shortcut) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || isTyping(event.target)) return;
      event.preventDefault();
      ref.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [shortcut]);

  return (
    <div role="search" className={cn('relative min-w-0', className)}>
      <Search className="pointer-events-none absolute left-2 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" aria-hidden="true" />
      <input ref={ref} type="search" aria-label={label} placeholder={label} title={shortcut ? 'Atalho: /' : undefined} aria-keyshortcuts={shortcut ? '/' : undefined}
        value={value} onChange={(event) => onChange(event.target.value)} className={cn(controlClasses, 'h-8 pl-8 pr-2 max-lg:h-10')} />
    </div>
  );
}
