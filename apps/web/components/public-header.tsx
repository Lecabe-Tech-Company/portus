'use client';

import Link from 'next/link';
import { Logo } from '@/components/brand';
import { useSignedIn } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { useTheme } from '@/lib/theme';

/** Alterna claro e escuro fora do painel, onde não há menu lateral. */
function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const label = theme === 'dark' ? 'Usar tema claro' : 'Usar tema escuro';
  return (
    <button type="button" onClick={toggleTheme} aria-label={label} title={label} className="grid size-10 place-items-center rounded-[var(--radius-control)] text-[var(--title)] hover:bg-[var(--surface-hover)]">
      <svg viewBox="0 0 24 24" className="size-4" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" />
      </svg>
    </button>
  );
}

/** Barra das páginas de leitura, abertas a todos. Quem já entrou volta por ela ao painel. */
export function PublicHeader({ section }: { section?: { label: string; href: string } }) {
  const signedIn = useSignedIn();
  return (
    <header className="sticky top-0 z-20 flex min-h-14 items-center justify-between gap-4 border-b border-[var(--border)] bg-[var(--background)] px-4 sm:px-8">
      <div className="flex items-center gap-3">
        <Logo href={signedIn ? '/dashboard' : '/'} />
        {section && <Link href={section.href} className="inline-flex max-[359px]:hidden min-h-10 items-center text-[14px] text-[var(--muted)] hover:text-[var(--title)] hover:underline">{section.label}</Link>}
      </div>
      <div className="flex items-center gap-2">
        <ThemeToggle />
        <Link href={signedIn ? '/dashboard' : '/login'} className={cn('inline-flex h-10 items-center rounded-[var(--radius-control)] px-3 text-[14px] font-[475] text-[var(--accent-strong)] hover:bg-[var(--accent-soft)]', signedIn === null && 'invisible')}>
          {signedIn ? 'Abrir painel' : 'Entrar'}
        </Link>
      </div>
    </header>
  );
}
