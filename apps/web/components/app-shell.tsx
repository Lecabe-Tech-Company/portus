'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  BookOpen,
  ChevronsUpDown,
  KeyRound,
  LockKeyhole,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  ScrollText,
  Settings,
  ShieldCheck,
  Webhook,
  type LucideIcon,
  Coins,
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
import type { Me } from '@/lib/types';
import { cn } from '@/lib/utils';

const STORAGE_KEY = 'plugway-sidebar-collapsed';

type NavItem = { href: string; label: string; icon: LucideIcon };
type NavGroup = { label?: string; items: NavItem[] };

function navGroups(user: Me): NavGroup[] {
  const groups: NavGroup[] = [
    { items: [{ href: '/dashboard', label: 'Visão geral', icon: LayoutDashboard }] },
    {
      label: 'Hub',
      items: [
        { href: '/installations', label: 'Meus MCPs', icon: Plug },
        { href: '/endpoints', label: 'Endpoints REST', icon: Webhook },
        { href: '/stored-values', label: 'Secrets & Variables', icon: LockKeyhole },
        { href: '/credentials', label: 'Credenciais', icon: KeyRound },
        { href: '/catalog', label: 'Catálogo', icon: BookOpen },
      ],
    },
    {
      label: 'Observabilidade',
      items: [
        { href: '/logs', label: 'Chamadas', icon: ScrollText },
        { href: '/usage', label: 'Uso', icon: Activity },
        { href: '/tokens', label: 'Tokens', icon: Coins },
      ],
    },
  ];
  if (user.role === 'admin') groups.push({ label: 'Plataforma', items: [{ href: '/admin', label: 'Admin', icon: ShieldCheck }] });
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
          'flex w-full items-center rounded-[var(--radius-control)] text-left transition-colors hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]',
          collapsed ? 'justify-center p-1.5' : 'gap-3 px-2 py-2',
        )}
        aria-label={`Conta: ${user.name}`}
      >
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-[11px] font-semibold text-primary-foreground">
          {initials(user.name)}
        </span>
        {!collapsed && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold leading-5 text-foreground">{user.name}</span>
              <span className="block truncate text-[12px] leading-4 text-[var(--muted)]">{user.email}</span>
            </span>
            <ChevronsUpDown className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
          </>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>Conectado como</DropdownMenuLabel>
        <div className="px-2.5 pb-2">
          <p className="truncate text-[14px] font-medium text-[var(--title)]">{user.name}</p>
          <p className="truncate text-[12px] text-[var(--muted)]">{user.email}</p>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => router.push('/settings')}>
          <Settings /> Configurações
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
  const isActive = (href: string) => pathname === href || pathname.startsWith(href + '/');
  const linkClass = (active: boolean) =>
    cn(
      'relative flex h-8 items-center rounded-md text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]',
      collapsed ? 'justify-center px-0' : 'gap-2 px-2',
      active ? 'bg-[var(--sidebar-active)] font-medium text-foreground' : 'text-[var(--text)] hover:bg-[var(--sidebar-active)] hover:text-foreground',
    );

  return (
    <div className="flex h-full flex-col bg-[var(--sidebar)] text-[var(--text)]">
      <div className={cn('flex h-12 items-center px-4 pt-2', collapsed && 'justify-center px-2')}>
        {collapsed ? <Logo href="/dashboard" className="[&>span:last-child]:hidden" /> : <Logo href="/dashboard" />}
      </div>
      <div className={cn('px-3 pt-2', collapsed && 'px-2')}>
        <AccountMenu user={user} collapsed={collapsed} onLogout={onLogout} />
      </div>
      <nav aria-label="Navegação principal" className={cn('mt-4 flex-1 space-y-5 overflow-y-auto overflow-x-hidden pb-4', collapsed ? 'px-2' : 'px-3')}>
        {navGroups(user).map((group, index) => (
          <section key={group.label ?? index} aria-label={group.label}>
            {group.label &&
              (collapsed ? (
                <div className="mx-auto mb-2 h-px w-6 bg-[var(--border)]" aria-hidden="true" />
              ) : (
                <p className="eyebrow mb-1 px-2">{group.label}</p>
              ))}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(item.href);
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
                    <Icon className={cn('size-4 shrink-0', active ? 'text-primary' : 'text-muted-foreground')} strokeWidth={1.75} />
                    {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                  </Link>
                );
              })}
            </div>
          </section>
        ))}
      </nav>
      <div className={cn('border-t border-[var(--border)] py-3', collapsed ? 'px-2' : 'px-3')}>
        <Link
          href="/settings"
          onClick={onNavigate}
          aria-current={isActive('/settings') ? 'page' : undefined}
          title={collapsed ? 'Configurações' : undefined}
          className={linkClass(isActive('/settings'))}
        >
          <Settings className={cn('size-4 shrink-0', isActive('/settings') ? 'text-primary' : 'text-muted-foreground')} strokeWidth={1.75} />
          {!collapsed && <span className="flex-1 truncate">Configurações</span>}
        </Link>
        <div className={cn('mt-1 flex items-center', collapsed ? 'flex-col gap-1' : 'justify-between')}>
          <button
            type="button"
            onClick={onLogout}
            title={collapsed ? 'Sair' : undefined}
            className={cn(
              'flex h-8 items-center gap-2 rounded-md px-2 text-[13px] text-muted-foreground transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--title)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]',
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
              className="grid h-8 w-8 place-items-center rounded-[var(--radius-control)] text-[var(--muted)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--title)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]"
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
      <div className="hidden w-[var(--sidebar-width)] shrink-0 border-r border-[var(--border)] bg-white p-3 lg:block">
        <Skeleton className="h-12 w-full" />
        <div className="mt-6 space-y-2">
          {Array.from({ length: 7 }, (_, i) => (
            <Skeleton key={i} className="h-8 w-full" />
          ))}
        </div>
      </div>
      <div className="flex-1 p-6 lg:p-8">
        <Skeleton className="h-8 w-48" />
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
          <Skeleton className="h-36" />
        </div>
      </div>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { user, mfaPending, loading, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem(STORAGE_KEY) === '1');
    } catch {
      /* armazenamento indisponível: mantém o menu aberto */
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
    <div className="min-h-screen bg-[var(--background)]">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[80] focus:rounded-md focus:bg-white focus:px-3 focus:py-2">
        Pular para o conteúdo
      </a>
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-30 hidden border-r border-[var(--border)] transition-[width] duration-200 lg:block',
          collapsed ? 'w-[var(--sidebar-width-collapsed)]' : 'w-[var(--sidebar-width)]',
        )}
      >
        <Sidebar pathname={pathname} onNavigate={() => undefined} user={user} onLogout={logout} collapsed={collapsed} onToggleCollapse={toggleCollapsed} />
      </aside>

      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-[var(--border)] bg-white px-4 lg:hidden">
        <Logo href="/dashboard" />
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Abrir menu"
          className="grid h-10 w-10 place-items-center rounded-[var(--radius-control)] text-[var(--title)] hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      <Dialog open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-[280px] p-0">
          <DialogTitle className="sr-only">Menu</DialogTitle>
          <Sidebar pathname={pathname} onNavigate={() => setOpen(false)} user={user} onLogout={logout} collapsed={false} />
        </SheetContent>
      </Dialog>

      <main
        id="main"
        className={cn('min-w-0 transition-[padding] duration-200', collapsed ? 'lg:pl-[var(--sidebar-width-collapsed)]' : 'lg:pl-[var(--sidebar-width)]')}
      >
        <div className="mx-auto w-full max-w-[1200px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</div>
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
