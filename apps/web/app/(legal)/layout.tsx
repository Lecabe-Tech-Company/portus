import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo } from '@/components/brand';

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6">
      <header className="border-b border-[var(--border)] py-6">
        <Logo />
      </header>
      <main className="py-12 leading-7 text-[var(--muted)]">{children}</main>
      <footer className="flex flex-wrap gap-x-5 gap-y-2 border-t border-[var(--border)] py-6 text-sm text-[var(--muted)]">
        <Link href="/" className="underline">Página inicial</Link>
        <Link href="/privacy" className="underline">Política de Privacidade</Link>
        <Link href="/terms" className="underline">Termos de Serviço</Link>
      </footer>
    </div>
  );
}
