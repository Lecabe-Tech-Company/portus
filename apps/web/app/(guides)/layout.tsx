import Link from 'next/link';
import type { ReactNode } from 'react';
import { PublicHeader } from '@/components/public-header';

export default function GuidesLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <PublicHeader section={{ label: 'Guias', href: '/guides' }} />
      <main className="mx-auto w-full max-w-[1184px] flex-1 px-4 py-6 sm:px-8 lg:py-12">{children}</main>
      <footer className="flex flex-wrap gap-x-6 border-t border-[var(--border)] px-4 py-4 text-[13px] text-[var(--muted)] sm:px-8 [&_a]:inline-flex [&_a]:min-h-10 [&_a]:items-center [&_a:hover]:text-[var(--title)] [&_a:hover]:underline">
        <Link href="/">Página inicial</Link>
        <Link href="/privacy">Política de Privacidade</Link>
        <Link href="/terms">Termos de Serviço</Link>
      </footer>
    </div>
  );
}
