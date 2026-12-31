'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Wrench } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { formatInteger, toolsLabel } from '@/components/connector/format';
import { ToolDetail } from '@/components/connector/tool-detail';
import { UsageBar } from '@/components/connector/usage-bar';
import type { ConnectorAccess } from '@/components/connector/use-connector-access';
import type { ToolUsage } from '@/components/connector/use-connector-usage';
import { EmptyState } from '@/components/empty-state';
import { LoadMore } from '@/components/ui/load-more';
import { Skeleton } from '@/components/ui/skeleton';
import { SplitView } from '@/components/ui/split-view';
import { useInfinite } from '@/lib/use-infinite';
import type { Tool } from '@/lib/types';
import { cn } from '@/lib/utils';

export type ToolView = 'all' | 'used' | 'idle';

const EMPTY: Record<ToolView, { title: string; description: string }> = {
  all: { title: 'Nenhuma ferramenta', description: 'O conector ainda não trouxe ferramentas.' },
  used: { title: 'Nenhuma ferramenta em uso', description: 'As que forem chamadas nos últimos 7 dias aparecem aqui.' },
  idle: { title: 'Todas estão em uso', description: 'Cada ferramenta foi chamada ao menos uma vez nos últimos 7 dias.' },
};

const firstLine = (text: string | undefined) => text?.trim().split('\n')[0];

/** Ferramentas do conector: lista ordenada por uso e, ao lado, a ferramenta escolhida. */
export function ToolBrowser({ tools, usage, usageFailed, query, view, access, detailOpen, onDetailOpenChange, onOpenAccess, footnote }: {
  tools: Tool[];
  /** Uso por ferramenta. Vazio enquanto carrega. */
  usage: Map<string, ToolUsage> | undefined;
  usageFailed: boolean;
  query: string;
  view: ToolView;
  access: ConnectorAccess;
  detailOpen: boolean;
  onDetailOpenChange: (open: boolean) => void;
  onOpenAccess: () => void;
  footnote: string;
}) {
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const term = query.trim().toLocaleLowerCase('pt-BR');
  const callsOf = (tool: Tool) => usage?.get(tool.name)?.calls ?? 0;

  const sorted = useMemo(() => [...tools].sort((a, b) => (usage?.get(b.name)?.calls ?? 0) - (usage?.get(a.name)?.calls ?? 0)), [tools, usage]);
  const listed = sorted.filter((tool) =>
    (view === 'all' || (view === 'used') === callsOf(tool) > 0) &&
    (!term || `${tool.name} ${tool.description ?? ''}`.toLocaleLowerCase('pt-BR').includes(term)));
  const { visible, hasMore, showMore, endRef } = useInfinite(listed, { resetKey: `${term}|${view}` });
  const selected = listed.find((tool) => tool.name === selectedName) ?? listed[0];
  const most = sorted[0] ? callsOf(sorted[0]) : 0;
  const total = useMemo(() => [...(usage?.values() ?? [])].reduce((sum, row) => sum + row.calls, 0), [usage]);

  // No celular a lista some ao abrir o detalhe; o foco acompanha para não se perder.
  const wasOpen = useRef(detailOpen);
  useEffect(() => {
    if (wasOpen.current === detailOpen) return;
    wasOpen.current = detailOpen;
    if (window.matchMedia('(min-width: 1024px)').matches) return;
    rootRef.current?.querySelector<HTMLElement>(detailOpen ? 'section button' : '[aria-current="true"]')?.focus();
  }, [detailOpen]);

  if (!usage && !usageFailed) return <ToolBrowserSkeleton />;
  if (!selected) return <EmptyState icon={Wrench} {...(term ? { title: 'Nenhuma ferramenta encontrada', description: `Nada com “${query.trim()}” neste filtro.` } : EMPTY[view])} />;

  return (
    <div ref={rootRef} className="flex min-h-0 flex-1 flex-col">
      <SplitView
        detailKey={selected.name}
        detailOpen={detailOpen}
        onBack={() => onDetailOpenChange(false)}
        className="lg:grid-cols-[minmax(0,3fr)_minmax(340px,2fr)] lg:gap-8 [&>section]:max-h-full [&>section]:self-start [&>section]:[scrollbar-width:none] lg:[@media(max-height:767px)]:[&>section]:py-4"
        list={
          <div className="min-h-0 flex-1 lg:overflow-y-auto lg:pb-8 lg:[mask-image:linear-gradient(to_bottom,#000_calc(100%-32px),transparent)] lg:[scrollbar-width:thin]">
            <ul aria-label="Ferramentas">
              <AnimatePresence initial={false} mode="popLayout">
                {visible.map((tool) => (
                  <motion.li key={tool.name} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
                    <ToolRow
                      tool={tool}
                      calls={callsOf(tool)}
                      most={most}
                      showUse={Boolean(usage)}
                      selected={tool === selected}
                      onPick={() => { setSelectedName(tool.name); onDetailOpenChange(true); }}
                    />
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
            {hasMore ? <LoadMore ref={endRef} onClick={showMore} /> : <p className="px-3 py-3 text-[13px] text-[var(--muted)]">{listed.length < tools.length ? `${formatInteger(listed.length)} de ${toolsLabel(tools.length)}.` : footnote}</p>}
          </div>
        }
        detail={<ToolDetail tool={selected} usage={usage?.get(selected.name)} total={total} showUse={Boolean(usage)} access={access} onOpenAccess={onOpenAccess} />}
      />
      <p className="sr-only" role="status">{term ? `${toolsLabel(listed.length)} na busca` : ''}</p>
    </div>
  );
}

function ToolRow({ tool, calls, most, showUse, selected, onPick }: {
  tool: Tool;
  calls: number;
  most: number;
  showUse: boolean;
  selected: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={selected ? 'true' : undefined}
      onClick={onPick}
      className={cn(
        'grid w-full grid-cols-[minmax(0,1fr)_64px] items-center gap-4 rounded-[var(--radius-control)] px-3 py-2 text-left hover:bg-[var(--surface-hover)] focus-visible:-outline-offset-2 sm:grid-cols-[minmax(0,1fr)_96px_64px]',
        // No celular lista e detalhe são duas telas, então a marca de escolhida só aparece no computador.
        'max-lg:px-0 lg:aria-[current=true]:bg-[var(--selected)] lg:aria-[current=true]:[&_.quiet]:text-[var(--on-selected)]',
      )}
    >
      <span className="min-w-0">
        <span className="block font-mono text-[13px] leading-5 text-[var(--title)] [overflow-wrap:anywhere]">{tool.name}</span>
        {tool.description && <span className="quiet block truncate text-[13px] leading-5 text-[var(--muted)]">{firstLine(tool.description)}</span>}
      </span>
      {showUse && (
        <>
          <UsageBar share={most ? calls / most : 0} className={cn('max-sm:hidden', selected && 'lg:bg-[var(--background)]')} />
          <span className="quiet tabular text-right text-[13px] text-[var(--muted)]">
            {calls ? formatInteger(calls) : 'sem uso'}
            {calls > 0 && <span className="sr-only"> chamadas</span>}
          </span>
        </>
      )}
    </button>
  );
}

export function ToolBrowserSkeleton() {
  return (
    <div role="status" aria-label="Carregando ferramentas" className="grid min-h-0 flex-1 gap-8 overflow-hidden lg:grid-cols-[minmax(0,3fr)_minmax(340px,2fr)]">
      <div className="grid content-start">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="grid h-14 grid-cols-[minmax(0,1fr)_64px] items-center gap-4 px-3 max-lg:px-0 sm:grid-cols-[minmax(0,1fr)_96px_64px]">
            <div className="grid gap-2"><Skeleton className="h-3 w-40" /><Skeleton className="h-3 w-3/4" /></div>
            <Skeleton className="h-2 max-sm:hidden" /><Skeleton className="ml-auto h-3 w-8" />
          </div>
        ))}
      </div>
      <Skeleton className="h-80 max-h-full rounded-[var(--radius-tile)] max-lg:hidden" />
    </div>
  );
}
