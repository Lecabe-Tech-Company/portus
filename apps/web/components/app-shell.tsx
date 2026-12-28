'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  Building2,
  Store,
  ChevronsUpDown,
  Coins,
  KeyRound,
  Library,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  ScrollText,
  Settings,
  ShieldCheck,
  Sun,
  Webhook,
  type LucideIcon,
} from 'lucide-react';
import { Logo } from '@/components/brand';
import { ConfirmDialogHost } from '@/components/ui/confirm-dialog';
import { Dialog, DialogTitle, SheetContent } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { AuthProvider, useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import type { Me } from '@/lib/types';
import { cn } from '@/lib/utils';

const STORAGE_KEY = 'plugway-sidebar-collapsed';

type NavItem = { href: string; label: string; icon: LucideIcon; match?: string[] };
type NavGroup = { label?: string; items: NavItem[] };

function navGroups(user: Me): NavGroup[] {
  const groups: NavGroup[] = [
    { items: [{ href: '/dashboard', label: 'Visão geral', icon: LayoutDashboard }] },
    {
      label: 'Conectar',
      items: [
        { href: '/catalog', label: 'Marketplace', icon: Store },
        { href: '/installations', label: 'Meus conectores', icon: Plug },
        { href: '/endpoints', label: 'APIs', icon: Webhook },
        { href: '/skills', label: 'Skills', icon: Library },
      ],
    },
    {
      label: 'Segurança & Acesso',
      items: [
        { href: '/company', label: 'Company', icon: Building2 },
        { href: '/stored-values', label: 'Segredos e variáveis', icon: LockKeyhole },
        { href: '/credentials', label: 'Credenciais', icon: KeyRound },
      ],
    },
    {
      label: 'Monitorar',
      items: [
        { href: '/logs', label: 'Chamadas', icon: ScrollText },
        { href: '/usage', label: 'Uso', icon: Activity },
        { href: '/tokens', label: 'Tokens', icon: Coins },
      ],
    },
  ];
  if (user.role === 'admin') {
    groups.push({ label: 'Plataforma', items: [{ href: '/admin', label: 'Admin', icon: ShieldCheck }] });
  }
  return groups;
}

function initials(value?: string | null) {
  const parts = (value ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'P';
  return (parts[0][0] + (parts[1]?.[0] ?? '')).toUpperCase();
}

function AccountMenu({ user, collapsed, onLogout }: { user: Me; collapsed: boolean; onLogout: () => void }) {
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          'flex w-full cursor-pointer items-center rounded-[var(--radius-control)] text-left transition-colors hover:bg-[var(--sidebar-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B13B]',
          collapsed ? 'justify-center p-1.5' : 'gap-2.5 px-2 py-2',
        )}
        aria-label={`Conta: ${user.name}`}
      >
        <span
          aria-hidden="true"
          className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#F4B13B] text-[11px] font-bold text-[#0F3D3A]"
        >
          {initials(user.name)}
        </span>
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold leading-5 text-[#FAF7F2]">{user.name}</span>
              <span className="block truncate text-[11.5px] leading-4 text-[var(--sidebar-muted)]">{user.email}</span>
            </span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 text-[var(--sidebar-muted)]" aria-hidden="true" />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" collisionPadding={12} className="w-72 max-w-[var(--radix-dropdown-menu-content-available-width)]">
        <DropdownMenuLabel className="mb-1.5 flex items-center gap-3 rounded-[var(--radius-control)] bg-[var(--surface-muted)] px-3 py-3 normal-case tracking-normal">
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-sm font-semibold text-[var(--title)]">{initials(user.name)}</span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold text-[var(--title)]">{user.name}</span>
            <span className="block truncate text-xs font-normal text-[var(--muted)]">{user.email}</span>
          </span>
        </DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => router.push('/settings')}>
          <Settings /> Configurações da conta
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={onLogout}>
          <LogOut /> Sair
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Sidebar({
  pathname,
  onNavigate,
  user,
  onLogout,
  collapsed,
  onToggleCollapse,
}: {
  pathname: string;
  onNavigate: () => void;
  user: Me;
  onLogout: () => void;
  collapsed: boolean;
  onToggleCollapse?: () => void;
}) {
  const { theme, toggleTheme } = useTheme();
  const isActive = (item: NavItem) => {
    const prefixes = item.match ?? [item.href];
    return prefixes.some((p) => pathname === p || pathname.startsWith(p + '/'));
  };

  const linkClass = (active: boolean) =>
    cn(
      'relative flex h-8.5 items-center rounded-[var(--radius-control)] text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B13B]',
      collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5',
      active
        ? 'bg-[var(--sidebar-active)] font-medium text-[var(--sidebar-active-text)]'
        : 'text-[var(--sidebar-text)] hover:bg-[var(--sidebar-hover)] hover:text-[#FAF7F2]',
    );

  return (
    <div className="flex h-full flex-col bg-[var(--sidebar)] text-[var(--sidebar-text)]">
      <div className={cn('flex h-13 items-center px-4 pt-2', collapsed && 'justify-center px-2')}>
        {collapsed ? (
          <Logo tone="light" href="/dashboard" className="[&>span:last-child]:hidden" />
        ) : (
          <Logo tone="light" href="/dashboard" />
        )}
      </div>

      <div className={cn('px-3 pt-1.5', collapsed && 'px-2')}>
        <AccountMenu user={user} collapsed={collapsed} onLogout={onLogout} />
      </div>

      <nav
        aria-label="Navegação principal"
        className={cn('mt-4 flex-1 space-y-5 overflow-y-auto overflow-x-hidden pb-4', collapsed ? 'px-2' : 'px-3')}
      >
        {navGroups(user).map((group, index) => (
          <section key={group.label ?? index} aria-label={group.label}>
            {group.label &&
              (collapsed ? (
                <div className="mx-auto mb-2 h-px w-6 bg-[var(--sidebar-border)]" aria-hidden="true" />
              ) : (
                <p className="mb-1.5 px-2.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[var(--sidebar-muted)]">
                  {group.label}
                </p>
              ))}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(item);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    title={collapsed ? item.label : undefined}
                    className={linkClass(active)}
                  >
                    {active && !collapsed && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[#F4B13B]"
                      />
                    )}
                    <Icon
                      className={cn(
                        'size-4 shrink-0',
                        active ? 'text-[var(--sidebar-active-icon)]' : 'text-[var(--sidebar-muted)]',
                      )}
                      strokeWidth={1.8}
                    />
                    {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          </section>
        ))}
      </nav>

      <div className={cn('border-t border-[var(--sidebar-border)] py-3', collapsed ? 'px-2' : 'px-3')}>
        <Link
          href="/settings"
          onClick={onNavigate}
          aria-current={pathname === '/settings' ? 'page' : undefined}
          title={collapsed ? 'Configurações' : undefined}
          className={linkClass(pathname === '/settings')}
        >
          <Settings
            className={cn(
              'size-4 shrink-0',
              pathname === '/settings' ? 'text-[var(--sidebar-active-icon)]' : 'text-[var(--sidebar-muted)]',
            )}
            strokeWidth={1.8}
          />
          {!collapsed && <span className="flex-1 truncate">Configurações</span>}
        </Link>

        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Alternar para modo claro' : 'Alternar para modo escuro'}
          className={cn(
            'mt-0.5 flex h-8.5 w-full cursor-pointer items-center rounded-[var(--radius-control)] text-[13px] text-[var(--sidebar-text)] transition-colors hover:bg-[var(--sidebar-hover)] hover:text-[#FAF7F2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B13B]',
            collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5',
          )}
        >
          {theme === 'dark' ? (
            <Sun className="size-4 shrink-0 text-[#F4B13B]" aria-hidden="true" />
          ) : (
            <Moon className="size-4 shrink-0 text-[var(--sidebar-muted)]" aria-hidden="true" />
          )}
          {!collapsed && <span className="flex-1 truncate text-left">{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>}
        </button>

        <div className={cn('mt-1 flex items-center', collapsed ? 'flex-col gap-1' : 'justify-between')}>
          <button
            type="button"
            onClick={onLogout}
            title={collapsed ? 'Sair' : undefined}
            className={cn(
              'flex h-8 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] px-2.5 text-[13px] text-[var(--sidebar-muted)] transition-colors hover:bg-[var(--sidebar-hover)] hover:text-[#FAF7F2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B13B]',
              collapsed && 'w-9 justify-center px-0',
            )}
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {collapsed ? <span className="sr-only">Sair</span> : 'Sair'}
          </button>
          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}
              title={`${collapsed ? 'Expandir' : 'Recolher'} menu  [`}
              className="grid h-8 w-8 cursor-pointer place-items-center rounded-[var(--radius-control)] text-[var(--sidebar-muted)] transition-colors hover:bg-[var(--sidebar-hover)] hover:text-[#FAF7F2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B13B]"
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ShellSkeleton() {
  return (
    <div className="flex min-h-screen bg-[var(--background)]" role="status" aria-label="Carregando">
      <div className="hidden w-[var(--sidebar-width)] shrink-0 bg-[var(--sidebar)] p-3 lg:block">
        <Skeleton className="h-10 w-full bg-white/10" />
        <div className="mt-6 space-y-2">
          {Array.from({ length: 7 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-full bg-white/10" />
          ))}
        </div>
      </div>
      <div className="flex-1 p-6 lg:p-8">
        <Skeleton className="h-8 w-48" />
        <div className="mt-8 grid gap-4 md:grid-cols-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      </div>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const entrance = contentRef.current?.animate(
      [{ opacity: 0.88, transform: 'translateY(5px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: 180, easing: 'ease-out' },
    );
    return () => entrance?.cancel();
  }, [pathname]);
  const { user, mfaPending, loading, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(STORAGE_KEY) === '1');
    } catch {
      /* armazenamento indisponível */
    }
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((value) => {
      try {
        localStorage.setItem(STORAGE_KEY, value ? '0' : '1');
      } catch {
        /* ignora */
      }
      return !value;
    });
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing = target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
      if (event.key === '[' && !typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        toggleCollapsed();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleCollapsed]);

  useEffect(() => {
    if (loading || user) return;
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    router.replace(mfaPending ? `/mfa?next=${next}` : `/login?next=${next}`);
  }, [loading, user, mfaPending, router]);

  if (loading || !user) return <ShellSkeleton />;

  return (
    // UX-01: altura fixa da janela; o documento nunca rola. As telas preenchem a área do <main>.
    <div className="flex h-dvh flex-col overflow-hidden bg-[var(--background)]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:rounded-md focus:bg-[var(--surface)] focus:px-3 focus:py-2 focus:text-[var(--title)]"
      >
        Pular para o conteúdo
      </a>

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-30 hidden transition-[width] duration-200 lg:block',
          collapsed ? 'w-[var(--sidebar-width-collapsed)]' : 'w-[var(--sidebar-width)]',
        )}
      >
        <Sidebar
          pathname={pathname}
          onNavigate={() => undefined}
          user={user}
          onLogout={logout}
          collapsed={collapsed}
          onToggleCollapse={toggleCollapsed}
        />
      </aside>

      <header className="z-20 flex h-14 shrink-0 items-center justify-between bg-[var(--sidebar)] px-4 text-[#FAF7F2] lg:hidden">
        <Logo tone="light" href="/dashboard" />
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Abrir menu"
          className="grid h-10 w-10 cursor-pointer place-items-center rounded-[var(--radius-control)] text-[#FAF7F2] hover:bg-[var(--sidebar-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B13B]"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      <Dialog open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-[264px] border-0 bg-[var(--sidebar)] p-0">
          <DialogTitle className="sr-only">Menu</DialogTitle>
          <Sidebar
            pathname={pathname}
            onNavigate={() => setOpen(false)}
            user={user}
            onLogout={logout}
            collapsed={false}
          />
        </SheetContent>
      </Dialog>

      <main
        id="main"
        tabIndex={-1}
        className={cn(
          // shortcut: overflow-y-auto como rede de segurança para telas ainda não ajustadas; a meta é 0 px de scroll em todas.
          'relative min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden outline-none motion-safe:transition-[padding] motion-safe:duration-200',
          collapsed ? 'lg:pl-[var(--sidebar-width-collapsed)]' : 'lg:pl-[var(--sidebar-width)]',
        )}
      >
        <div ref={contentRef} className="mx-auto flex h-full w-full max-w-[2160px] flex-col px-4 py-4 sm:px-6 lg:px-8 lg:py-5">
          {children}
        </div>
      </main>
      <ConfirmDialogHost />
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <Shell>{children}</Shell>
    </AuthProvider>
  );
}
