'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { ShortcutBar } from '@/components/shell/shortcut-bar';
import { Sidebar } from '@/components/shell/sidebar';
import { SidebarProvider, useSidebar } from '@/components/shell/sidebar-state';
import { ConfirmDialogHost } from '@/components/ui/confirm-dialog';
import { Dialog, DialogTitle, SheetContent } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { AuthProvider, useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

function ShellSkeleton() {
  return (
    <div className="flex h-dvh bg-[var(--background)]" role="status" aria-label="Carregando">
      <div className="hidden w-[var(--sidebar-width)] shrink-0 border-r border-[var(--sidebar-border)] bg-[var(--sidebar)] px-4 lg:block">
        <div className="-mx-4 flex h-[var(--bar-height)] items-center gap-2 border-b border-[var(--sidebar-border)] px-4">
          <Skeleton className="size-8" />
          <Skeleton className="h-4 w-24" />
        </div>
        <div className="mt-4 grid gap-1">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-8" />)}
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex h-[var(--bar-height)] items-center border-b border-[var(--border)] px-4 lg:px-8"><Skeleton className="h-5 w-40" /></div>
        <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4 lg:p-8">
          {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-24" />)}
        </div>
      </div>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const contentRef = useRef<HTMLDivElement>(null);
  const { user, mfaPending, loading, logout } = useAuth();
  const { collapsed } = useSidebar();
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const entrance = contentRef.current?.animate(
      [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0)' }],
      { duration: 240, easing: 'cubic-bezier(.2, .8, .2, 1)' },
    );
    return () => entrance?.cancel();
  }, [pathname]);

  useEffect(() => {
    if (loading || user) return;
    const next = encodeURIComponent(window.location.pathname + window.location.search);
    router.replace(mfaPending ? `/mfa?next=${next}` : `/login?next=${next}`);
  }, [loading, user, mfaPending, router]);

  if (loading || !user) return <ShellSkeleton />;

  return (
    // UX-01: altura fixa da janela; o documento nunca rola. As telas preenchem a área do <main>.
    <div className="flex h-dvh overflow-hidden bg-[var(--background)] max-lg:flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[80] focus:rounded-[var(--radius-control)] focus:bg-[var(--surface)] focus:px-4 focus:py-2 focus:font-semibold focus:text-[var(--title)]"
      >
        Ir para o conteúdo
      </a>

      <aside
        className={cn(
          'relative z-30 hidden shrink-0 transition-[width] duration-200 ease-out lg:block',
          collapsed ? 'w-[var(--sidebar-width-collapsed)]' : 'w-[var(--sidebar-width)]',
        )}
      >
        <Sidebar user={user} onLogout={logout} collapsed={collapsed} />
      </aside>

      <div className="watermark flex min-h-0 min-w-0 flex-1 flex-col">
        <main
          id="main"
          tabIndex={-1}
          // shortcut: overflow-y-auto como rede de segurança para telas ainda não ajustadas; a meta é 0 px de scroll em todas.
          className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden outline-none focus-visible:shadow-none"
        >
          <div ref={contentRef} className="mx-auto flex h-full w-full max-w-[2160px] flex-col px-4 pb-4 sm:px-6 lg:px-8 lg:pb-6">
            {children}
          </div>
        </main>
      </div>

      <ShortcutBar menuOpen={menuOpen} onOpenMenu={() => setMenuOpen(true)} />
      <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
        <SheetContent side="left" className="w-[min(88vw,320px)] border-0 p-0">
          <DialogTitle className="sr-only">Menu</DialogTitle>
          <Sidebar user={user} onLogout={logout} onNavigate={() => setMenuOpen(false)} touch />
        </SheetContent>
      </Dialog>
      <ConfirmDialogHost />
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <SidebarProvider>
        <Shell>{children}</Shell>
      </SidebarProvider>
    </AuthProvider>
  );
}
