'use client';

import { useEffect, useRef } from 'react';
import { ChevronLeft } from 'lucide-react';
import { motion } from 'motion/react';
import { SmallLogo } from '@/components/small-logo';
import { ConnectorScope } from '@/components/connector-scope';
import { accessOf } from '@/lib/grant-access';
import type { Grant, InstallationSummary } from '@/lib/types';

/** Ferramentas ou endpoints de um conector, no lugar da lista de conexões. */
export function ConnectionScope({ grant, item, query, onChange, onBack }: {
  grant: Grant;
  item: InstallationSummary;
  query: string;
  onChange: (ids: string[] | null, text: string) => void;
  onBack: () => void;
}) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus({ preventScroll: true }), []);
  return (
    <motion.div initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.18, ease: 'easeOut' }} className="flex min-h-0 flex-1 flex-col">
      <ConnectorScope item={item} entry={accessOf(grant).scope[item.id]} query={query} onChange={onChange} fill heading={(
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-[13px]">
          <button ref={back} type="button" onClick={onBack} className="-ml-1 inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] pr-2 font-[475] text-[var(--accent-strong)] hover:bg-[var(--accent-soft)] max-lg:h-10">
            <ChevronLeft className="size-4" aria-hidden="true" /> <span className="lg:hidden">Voltar</span><span className="max-lg:hidden">Conexões</span>
          </button>
          <span className="text-[var(--muted)] [overflow-wrap:anywhere]">{grant.name} <span aria-hidden="true">/</span></span>
          <SmallLogo item={item} />
          <h2 className="min-w-0 text-[16px] leading-6 text-[var(--title)] [overflow-wrap:anywhere]">{item.name}</h2>
        </div>
      )} />
    </motion.div>
  );
}
