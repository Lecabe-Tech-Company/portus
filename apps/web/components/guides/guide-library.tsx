'use client';

import { useState } from 'react';
import { SearchX } from 'lucide-react';
import { motion, MotionConfig } from 'motion/react';
import { EmptyState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';
import { SearchField } from '@/components/ui/search-field';
import { GUIDE_GROUPS, GUIDES, type Guide, type GuideGroup } from '@/lib/guides';
import { GuideLine, SystemTile } from './guide-link';

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim();

const INDEX = GUIDES.map((guide) => ({
  guide,
  title: plain(guide.title),
  body: plain([guide.lead, guide.brand, ...(guide.need ?? []), ...guide.steps.flatMap((step) => [step.title, step.text, step.tip])].join(' ')),
}));

/** Palavra no título vale mais do que no texto. Palavras de até duas letras não contam. O(guias × palavras). */
function search(query: string): Guide[] {
  const term = plain(query);
  const words = term.split(/\s+/).filter((word) => word.length > 2);
  return INDEX
    .map(({ guide, title, body }) => ({
      guide,
      score: (title.includes(term) ? 10 : 0) + words.reduce((sum, word) => sum + (title.includes(word) ? 3 : 0) + (body.includes(word) ? 1 : 0), 0),
    }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ guide }) => guide);
}

export function GuideLibrary() {
  const [query, setQuery] = useState('');
  const results = query.trim() ? search(query) : null;
  return (
    <MotionConfig reducedMotion="user">
      <h1 className="text-balance text-[40px] leading-[48px] text-[var(--title)] max-sm:text-[28px] max-sm:leading-9">Como fazer no Plugway</h1>
      <p className="mt-2 text-[16px] leading-6">Passo a passo em português, sem precisar de conta.</p>
      <SearchField label="O que você quer fazer?" value={query} onChange={setQuery} shortcut className="mt-6 max-w-[640px] [&_input]:h-14 [&_input]:pl-12 [&_input]:text-[16px] [&_svg]:left-4 [&_svg]:size-5" />

      {results && (
        <section aria-live="polite" aria-label="Resultado da busca" className="mt-8">
          {results.length > 0 && <h2 className="mb-2 text-[16px] leading-6 text-[var(--title)]">{results.length === 1 ? '1 guia' : `${results.length} guias`}</h2>}
          {results.map((guide) => <GuideLine key={guide.slug} guide={guide} title={guide.title} />)}
          {!results.length && <EmptyState icon={SearchX} title="Nenhum guia sobre isso ainda" description="Tente o nome do sistema ou o que você quer fazer." action={<Button variant="outline" onClick={() => setQuery('')}>Ver todos os guias</Button>} />}
        </section>
      )}
      {!results && (Object.keys(GUIDE_GROUPS) as GuideGroup[]).map((group, i) => {
        const guides = GUIDES.filter((guide) => guide.group === group);
        return (
          <motion.section key={group} aria-labelledby={`group-${group}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24, delay: i * 0.05 }} className="mt-10">
            <h2 id={`group-${group}`} className="text-[18px] leading-6 text-[var(--title)]">{GUIDE_GROUPS[group].name}</h2>
            <p className="mb-2 mt-1 text-[14px] leading-5">{GUIDE_GROUPS[group].text}</p>
            {group === 'systems'
              ? <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{guides.map((guide) => <li key={guide.slug}><SystemTile guide={guide} /></li>)}</ul>
              : guides.map((guide) => <GuideLine key={guide.slug} guide={guide} />)}
          </motion.section>
        );
      })}
    </MotionConfig>
  );
}
