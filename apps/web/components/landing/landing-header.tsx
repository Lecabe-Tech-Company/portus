'use client';

import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { Logo } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { useSignedIn } from '@/lib/auth';
import { cn } from '@/lib/utils';

const SECTIONS = [
  ['mcps', 'Conectores'],
  ['credenciais', 'Conexões'],
  ['observabilidade', 'Observabilidade'],
  ['clientes', 'Clientes'],
  ['faq', 'FAQ'],
];

export function LandingHeader() {
  const signedIn = useSignedIn();
  return (
    <header className="sticky top-0 z-20 bg-[var(--background)]">
      <div className="mx-auto flex min-h-16 max-w-[1440px] flex-wrap items-center justify-between gap-x-2 px-4 sm:px-8">
        <Logo href={signedIn ? '/dashboard' : '/'} />
        <nav aria-label="Seções" className="hidden items-center text-[14px] font-[475] lg:flex">
          {SECTIONS.map(([id, label]) => <a key={id} href={`#${id}`} className="inline-flex h-10 items-center rounded-[var(--radius-control)] px-3 hover:bg-[var(--surface-hover)] hover:text-[var(--title)]">{label}</a>)}
        </nav>
        <div className={cn('flex items-center gap-1 sm:gap-2', signedIn === null && 'invisible')}>
          {signedIn ? (
            <Button size="lg" asChild className="px-3 sm:px-6"><Link href="/dashboard">Abrir painel</Link></Button>
          ) : (
            <>
              <Button variant="ghost" size="lg" asChild className="px-3"><Link href="/login">Entrar</Link></Button>
              <Button size="lg" asChild className="px-3 max-[359px]:hidden sm:px-6"><Link href="/register">Começar</Link></Button>
            </>
          )}
        </div>
      </div>
      <details className="group border-y border-[var(--border)] px-4 text-[14px] sm:px-8 lg:hidden">
        <summary className="flex min-h-11 list-none items-center justify-between font-[475] text-[var(--title)] [&::-webkit-details-marker]:hidden">
          Explorar o Plugway <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <nav aria-label="Seções da página" className="grid grid-cols-2 pb-2">
          {SECTIONS.map(([id, label]) => <a key={id} href={`#${id}`} className="flex min-h-10 items-center">{label}</a>)}
        </nav>
      </details>
    </header>
  );
}
