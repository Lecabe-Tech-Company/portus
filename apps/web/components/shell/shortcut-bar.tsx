'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Menu } from 'lucide-react';
import type { ReactNode } from 'react';
import { isCurrent, isPanelCurrent, SHORTCUTS } from './navigation';

const ITEM =
  'group flex h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] leading-[14px] text-[var(--muted)] aria-[current=page]:font-semibold aria-[current=page]:text-[var(--title)]';

function Icon({ children }: { children: ReactNode }) {
  return (
    <span className="grid h-7 w-14 place-items-center rounded-full group-aria-[current=page]:bg-[var(--selected)] group-aria-[current=page]:text-[var(--on-selected)] max-[380px]:w-12 [&_svg]:size-5" aria-hidden="true">
      {children}
    </span>
  );
}

/** Celular: atalhos ao alcance do polegar. O último abre o menu completo. */
export function ShortcutBar({ menuOpen, onOpenMenu }: { menuOpen: boolean; onOpenMenu: () => void }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Atalhos" className="grid shrink-0 grid-cols-5 border-t border-[var(--border)] bg-[var(--surface-muted)] px-2 pt-1 pb-[calc(4px+env(safe-area-inset-bottom))] lg:hidden">
      {SHORTCUTS.map((item) => {
        const current = item.panel ? isPanelCurrent(pathname, item.panel) : isCurrent(pathname, item);
        return (
          <Link key={item.href} href={item.href} aria-current={current ? 'page' : undefined} className={ITEM}>
            <Icon><item.icon strokeWidth={1.8} /></Icon>
            <span className="truncate">{item.label}</span>
          </Link>
        );
      })}
      <button type="button" onClick={onOpenMenu} aria-label="Abrir menu" aria-expanded={menuOpen} className={ITEM}>
        <Icon><Menu strokeWidth={1.8} /></Icon>
        <span>Menu</span>
      </button>
    </nav>
  );
}
