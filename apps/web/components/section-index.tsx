'use client';

import { useEffect, useRef } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface IndexItem {
  id: string;
  label: string;
  icon?: LucideIcon;
}

/** Índice da página: acompanha a leitura. No computador fica ao lado; em tela menor vira uma faixa no topo. */
export function SectionIndex({ items, active, onPick, className }: {
  items: readonly IndexItem[];
  active: string;
  onPick: (id: string) => void;
  className?: string;
}) {
  const ref = useRef<HTMLElement>(null);

  // Na faixa do celular, o item atual pode estar fora da vista. Mexe só na faixa, nunca na página.
  useEffect(() => {
    const nav = ref.current;
    const current = nav?.querySelector<HTMLElement>('[aria-current=true]');
    if (nav && current) nav.scrollTo({ left: current.offsetLeft - nav.offsetLeft - 16 });
  }, [active]);

  return (
    <nav ref={ref} aria-label="Nesta página" className={cn('flex gap-1 max-lg:overflow-x-auto max-lg:[scrollbar-width:none] lg:flex-col', className)}>
      {items.map(({ id, label, icon: Icon }) => (
        <a key={id} href={`#${id}`} aria-current={id === active ? 'true' : undefined}
          onClick={(event) => { event.preventDefault(); onPick(id); }}
          className={cn(
            'relative flex min-h-10 shrink-0 items-center gap-3 px-3 text-[14px] leading-5 text-[var(--muted)] hover:text-[var(--title)] focus-visible:-outline-offset-2 aria-[current=true]:font-semibold aria-[current=true]:text-[var(--title)] lg:px-4 lg:py-2',
            "before:absolute before:bg-[var(--border-field)] before:content-[''] aria-[current=true]:before:bg-[var(--accent)] max-lg:before:inset-x-0 max-lg:before:bottom-0 max-lg:before:h-0.5 lg:before:inset-y-0 lg:before:left-0 lg:before:w-0.5 lg:aria-[current=true]:before:w-1",
          )}>
          {Icon && <Icon className="size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />}
          {label}
        </a>
      ))}
    </nav>
  );
}
