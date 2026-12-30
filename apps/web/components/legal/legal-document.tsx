'use client';

import Link from 'next/link';
import { type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { SectionIndex } from '@/components/section-index';
import { useScrollSpy } from '@/lib/use-scroll-spy';

export interface LegalSection {
  id: string;
  title: string;
  body: ReactNode;
}

const DOCUMENTS = [
  { href: '/terms', label: 'Termos' },
  { href: '/privacy', label: 'Privacidade' },
];

/** Leitura longa: índice ao lado e uma coluna de texto. O conteúdo vem pronto da página. */
export function LegalDocument({ title, current, sections }: { title: string; current: '/terms' | '/privacy'; sections: LegalSection[] }) {
  const items = sections.map(({ id, title: label }) => ({ id, label }));
  const { active, go } = useScrollSpy(items.map((item) => item.id));
  return (
    <div className="mx-auto grid max-w-[1120px] gap-8 px-4 py-8 sm:px-8 lg:grid-cols-[256px_minmax(0,680px)] lg:gap-16 lg:py-12">
      <aside className="max-lg:hidden">
        <SectionIndex items={items} active={active} onPick={go} className="sticky top-24" />
      </aside>
      <article className="min-w-0">
        <h1 className="text-balance text-[32px] leading-10 text-[var(--title)] sm:text-[40px] sm:leading-[48px]">{title}</h1>
        <nav aria-label="Documentos" className="mt-6 inline-flex gap-1 rounded-[var(--radius-control)] bg-[var(--surface-muted)] p-1">
          {DOCUMENTS.map((doc) => (
            <Link key={doc.href} href={doc.href} aria-current={doc.href === current ? 'page' : undefined}
              className="inline-flex h-8 items-center rounded-md px-3 text-[13px] text-[var(--muted)] hover:text-[var(--title)] pointer-coarse:h-10 aria-[current=page]:bg-[var(--selected)] aria-[current=page]:font-[475] aria-[current=page]:text-[var(--on-selected)]">
              {doc.label}
            </Link>
          ))}
        </nav>
        <details className="group mt-6 rounded-[var(--radius-card)] bg-[var(--tile)] lg:hidden">
          <summary className="flex min-h-12 list-none items-center justify-between px-4 text-[14px] font-[475] text-[var(--title)] [&::-webkit-details-marker]:hidden">
            Nesta página <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
          </summary>
          <ul className="px-4 pb-2">
            {items.map((item) => (
              <li key={item.id}><a href={`#${item.id}`} className="flex min-h-10 items-center text-[14px] text-[var(--accent-strong)]">{item.label}</a></li>
            ))}
          </ul>
        </details>
        <div className="mt-8 grid gap-8">
          {sections.map((section) => (
            <section key={section.id} id={section.id} aria-labelledby={`${section.id}-titulo`} className="scroll-mt-20">
              <h2 id={`${section.id}-titulo`} className="text-[20px] leading-7 text-[var(--title)]">{section.title}</h2>
              <p className="mt-2 text-[16px] leading-7 [overflow-wrap:anywhere] [&_a]:text-[var(--accent-strong)] [&_a]:underline [&_a]:underline-offset-4">{section.body}</p>
            </section>
          ))}
        </div>
      </article>
    </div>
  );
}
