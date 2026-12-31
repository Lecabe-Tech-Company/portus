import Link from 'next/link';
import { Check, ChevronLeft, Info, SearchX } from 'lucide-react';
import { CopyLine } from '@/components/copy-line';
import { EmptyState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';
import { GUIDE_GROUPS, GUIDES, nextGuide, type Guide, type GuideGroup } from '@/lib/guides';
import { GuideLine } from './guide-link';

/** Índice à esquerda e uma coluna estreita de leitura, com um passo por vez. */
export function GuideArticle({ guide }: { guide: Guide }) {
  const next = nextGuide(guide);
  return (
    <div className="grid gap-x-16 lg:grid-cols-[240px_minmax(0,680px)]">
      <GuideIndex current={guide} />
      <article>
        <Link href="/guides" className="mb-6 inline-flex min-h-10 items-center gap-1 text-[14px] font-[475] text-[var(--accent-strong)] hover:underline lg:hidden"><ChevronLeft className="size-4" aria-hidden="true" />Todos os guias</Link>
        <h1 className="text-balance text-[32px] leading-10 text-[var(--title)] max-sm:text-[26px] max-sm:leading-8">{guide.title}</h1>
        <p className="mt-2 text-[16px] leading-6">{guide.lead}</p>
        {guide.need && (
          <div className="mt-6 rounded-[var(--radius-card)] bg-[var(--tile)] p-4 text-[14px] leading-6">
            <h2 className="font-sans text-[14px] font-semibold text-[var(--title)] [font-stretch:100%]">Antes de começar</h2>
            <ul className="mt-1 list-disc pl-5">{guide.need.map((item) => <li key={item}>{item}</li>)}</ul>
          </div>
        )}
        <ol className="mt-8">
          {guide.steps.map((step, i) => (
            <li key={step.title} className="grid grid-cols-[32px_minmax(0,1fr)] gap-x-4 border-t border-[var(--border)] py-6">
              <span aria-hidden="true" className="display grid size-8 place-items-center rounded-[var(--radius-control)] bg-[var(--accent)] text-[14px] text-[var(--on-accent)]">{i + 1}</span>
              <div className="min-w-0">
                <h2 className="text-[16px] leading-8 text-[var(--title)]">{step.title}</h2>
                <p className="text-[16px] leading-6">{step.text}</p>
                {step.code && <div className="mt-3 [&>div]:lg:bg-[var(--surface-muted)]"><CopyLine value={step.code} label="Copiar" /></div>}
                {step.tip && <p className="mt-3 flex gap-2 text-[14px] leading-5 text-[var(--muted)]"><Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{step.tip}</p>}
              </div>
            </li>
          ))}
        </ol>
        {guide.end && <p className="flex gap-2 border-t border-[var(--border)] py-6 text-[16px] leading-6 text-[var(--title)]"><Check className="mt-1 size-4 shrink-0 text-[var(--positive)]" aria-hidden="true" />{guide.end}</p>}
        {next && <GuideLine guide={next} title={next.title} text="Próximo guia" />}
      </article>
    </div>
  );
}

function GuideIndex({ current }: { current: Guide }) {
  return (
    <nav aria-label="Todos os guias" className="hidden self-start text-[13px] leading-5 lg:sticky lg:top-24 lg:block">
      {(Object.keys(GUIDE_GROUPS) as GuideGroup[]).map((group) => (
        <div key={group} className="mb-6">
          <p className="mb-1 px-3 text-[12px] font-[475] text-[var(--muted)]">{GUIDE_GROUPS[group].name}</p>
          {GUIDES.filter((guide) => guide.group === group).map((guide) => (
            <Link key={guide.slug} href={`/guides/${guide.slug}`} aria-current={guide === current ? 'page' : undefined}
              className="block rounded-[var(--radius-control)] px-3 py-1.5 text-[var(--text)] hover:bg-[var(--surface-hover)] aria-[current=page]:bg-[var(--selected)] aria-[current=page]:font-[475] aria-[current=page]:text-[var(--on-selected)]">{guide.short}</Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

export function GuideNotFound() {
  return <EmptyState icon={SearchX} title="Este guia não existe" description="Ele pode ter mudado de nome." action={<Button asChild><Link href="/guides">Ver todos os guias</Link></Button>} />;
}
