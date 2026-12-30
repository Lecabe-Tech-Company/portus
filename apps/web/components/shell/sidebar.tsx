'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { usePathname, useRouter } from 'next/navigation';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight, LogOut, Settings } from 'lucide-react';
import { Logo } from '@/components/brand';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTheme } from '@/lib/theme';
import type { Me } from '@/lib/types';
import { cn } from '@/lib/utils';
import { isCurrent, isPanel, isPanelCurrent, navigationFor, type NavLink, type NavPanel } from './navigation';

const ITEM =
  'flex w-full shrink-0 items-center gap-2 rounded-[var(--radius-control)] px-2 text-left font-[475] text-[var(--sidebar-text)] hover:bg-[var(--sidebar-hover)] focus-visible:-outline-offset-2 aria-[current=page]:bg-[var(--sidebar-active)] aria-[current=page]:font-semibold aria-[current=page]:text-[var(--sidebar-active-text)]';

function initials(value?: string | null) {
  const parts = (value ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'P';
  return (parts[0][0] + (parts[1]?.[0] ?? '')).toUpperCase();
}

function ThemeButton({ className }: { className?: string }) {
  const { theme, toggleTheme } = useTheme();
  const label = theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro';
  return (
    <button type="button" onClick={toggleTheme} aria-label={label} title={label}
      className={cn('grid size-8 shrink-0 place-items-center rounded-[var(--radius-control)] text-[var(--sidebar-text)] hover:bg-[var(--sidebar-hover)]', className)}>
      <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" />
      </svg>
    </button>
  );
}

function AccountMenu({ user, collapsed, onLogout }: { user: Me; collapsed: boolean; onLogout: () => void }) {
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={`Conta: ${user.name}`}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-control)] text-left hover:bg-[var(--sidebar-hover)]">
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--accent)] text-[12px] font-semibold text-[var(--on-accent)]">
          {initials(user.name)}
        </span>
        <span className={cn('min-w-0 flex-1 transition-opacity', collapsed && 'opacity-0')}>
          <span className="block truncate text-[13px] font-semibold leading-4 text-[var(--sidebar-active-text)]">{user.name}</span>
          <span className="block truncate text-[12px] leading-4 text-[var(--sidebar-muted)]">{user.email}</span>
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" collisionPadding={16} className="w-56">
        <DropdownMenuItem onSelect={() => router.push('/settings')}><Settings /> Configurações da conta</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={onLogout}><LogOut /> Sair</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Segunda barra: abre ao lado da primeira, por cima da página. No celular ocupa o lugar do menu. */
function PanelNav({ panel, touch, onClose, onBack, onNavigate }: {
  panel: NavPanel;
  touch: boolean;
  onClose: () => void;
  /** Fecha e devolve o foco ao item que abriu. */
  onBack: () => void;
  onNavigate: () => void;
}) {
  const pathname = usePathname();
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const nav = ref.current;
    (nav?.querySelector<HTMLElement>('[aria-current=page]') ?? nav?.querySelector<HTMLElement>('a'))?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Escape fecha só a segunda barra; o menu do celular continua aberto.
      event.stopPropagation();
      onBack();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || nav?.contains(event.target) || event.target.closest('[data-nav-panel]')) return;
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [onClose, onBack]);

  return (
    <motion.nav ref={ref} aria-label={panel.label} id={`nav-${panel.id}`}
      initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
      className={cn('absolute inset-y-0 z-10 flex flex-col gap-3 overflow-y-auto bg-[var(--sidebar)] px-4 pb-4', touch ? 'inset-x-0' : 'left-full w-[264px] border-r border-[var(--sidebar-border)] shadow-[16px_0_32px_-24px_rgba(34,33,31,.45)]')}>
      <div className="-mx-4 flex h-[var(--bar-height)] shrink-0 items-center gap-2 border-b border-[var(--sidebar-border)] px-4">
        {touch && (
          <button type="button" onClick={onBack} aria-label="Voltar ao menu" className="-ml-2 grid size-10 place-items-center rounded-[var(--radius-control)] hover:bg-[var(--sidebar-hover)]">
            <ChevronLeft className="size-5" aria-hidden="true" />
          </button>
        )}
        <h2 className="text-[16px] leading-6 text-[var(--sidebar-active-text)]">{panel.label}</h2>
      </div>
      {panel.groups.map((group) => (
        <div key={group.label} role="group" aria-label={group.label} className="grid gap-1">
          <p className="px-2 pb-1 text-[13px] font-semibold text-[var(--sidebar-active-text)]">{group.label}</p>
          {group.items.map((item) => (
            <Link key={item.href} href={item.href} onClick={onNavigate} aria-current={isCurrent(pathname, item) ? 'page' : undefined}
              className={cn(ITEM, touch ? 'h-11 text-[16px]' : 'h-8 text-[13px]')}>
              <item.icon className="size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
              {item.label}
            </Link>
          ))}
        </div>
      ))}
    </motion.nav>
  );
}

export function Sidebar({ user, onLogout, onNavigate, collapsed = false, touch = false }: {
  user: Me;
  onLogout: () => void;
  onNavigate?: () => void;
  collapsed?: boolean;
  touch?: boolean;
}) {
  const pathname = usePathname();
  const [panel, setPanel] = useState<NavPanel | null>(null);
  const openedBy = useRef<HTMLElement | null>(null);
  const closePanel = useCallback(() => setPanel(null), []);
  // O item só volta a aceitar foco depois que o menu deixa de ser inerte.
  const backToMenu = useCallback(() => {
    flushSync(() => setPanel(null));
    openedBy.current?.focus();
  }, []);
  const size = touch ? 'h-11 text-[16px]' : 'h-8 text-[13px]';
  const navigate = () => { closePanel(); onNavigate?.(); };

  const link = (item: NavLink) => (
    <Link key={item.href} href={item.href} onClick={navigate} title={collapsed ? item.label : undefined}
      aria-current={!panel && isCurrent(pathname, item) ? 'page' : undefined} className={cn(ITEM, size)}>
      <item.icon className="size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
      <span className={cn('truncate transition-opacity', collapsed && 'opacity-0')}>{item.label}</span>
    </Link>
  );

  const opener = (item: NavPanel) => {
    const open = panel?.id === item.id;
    return (
      <button key={item.id} type="button" data-nav-panel title={collapsed ? item.label : undefined} onClick={(event) => { openedBy.current = event.currentTarget; setPanel(open ? null : item); }}
        aria-expanded={open} aria-controls={open ? `nav-${item.id}` : undefined}
        aria-current={open || (!panel && isPanelCurrent(pathname, item)) ? 'page' : undefined} className={cn(ITEM, size)}>
        <item.icon className="size-4 shrink-0" strokeWidth={1.8} aria-hidden="true" />
        <span className={cn('truncate transition-opacity', collapsed && 'opacity-0')}>{item.label}</span>
        <ChevronRight className={cn('ml-auto size-4 shrink-0 text-[var(--sidebar-muted)]', collapsed && 'hidden')} aria-hidden="true" />
      </button>
    );
  };

  return (
    <div className="relative h-full border-r border-[var(--sidebar-border)] bg-[var(--sidebar)] text-[var(--sidebar-text)]">
      {/* No celular a segunda barra cobre esta: o foco não pode parar no que está escondido. */}
      <div inert={touch && Boolean(panel)} className="flex h-full flex-col gap-4 overflow-hidden px-4 pb-4">
        <div className="-mx-4 flex h-[var(--bar-height)] shrink-0 items-center border-b border-[var(--sidebar-border)] px-4">
          <Logo href="/dashboard" compact={collapsed} />
        </div>
        <nav aria-label="Navegação principal" className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden [scrollbar-width:none]">
          {navigationFor(user).map((section, index) => (
            <section key={section.label ?? index} aria-label={section.label} className="grid gap-1">
              {section.label && (
                <p className={cn('px-2 pb-1 text-[12px] font-[475] leading-5 text-[var(--sidebar-muted)] whitespace-nowrap transition-opacity', collapsed && 'opacity-0')}>{section.label}</p>
              )}
              {section.entries.map((entry) => (isPanel(entry) ? opener(entry) : link(entry)))}
            </section>
          ))}
        </nav>
        {collapsed && <ThemeButton />}
        <div className="-mx-4 flex shrink-0 items-center gap-2 border-t border-[var(--sidebar-border)] px-4 pt-4">
          <AccountMenu user={user} collapsed={collapsed} onLogout={onLogout} />
          {!collapsed && <ThemeButton className={touch ? 'size-11' : undefined} />}
        </div>
      </div>
      <AnimatePresence>
        {panel && <PanelNav key={panel.id} panel={panel} touch={touch} onClose={closePanel} onBack={backToMenu} onNavigate={navigate} />}
      </AnimatePresence>
    </div>
  );
}
