import Link from 'next/link';
import type { ReactNode } from 'react';
import { PublicHeader } from '@/components/public-header';

export default function LegalLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader />
      <main className="flex-1">{children}</main>
      <footer className="flex flex-wrap gap-x-6 border-t border-[var(--border)] px-4 py-4 text-[13px] text-[var(--muted)] sm:px-8 [&_a]:inline-flex [&_a]:min-h-10 [&_a]:items-center [&_a:hover]:text-[var(--title)] [&_a:hover]:underline">
        <Link href="/">Página inicial</Link>
        <Link href="/privacy">Política de Privacidade</Link>
        <Link href="/terms">Termos de Serviço</Link>
      </footer>
    </div>
  );
}
