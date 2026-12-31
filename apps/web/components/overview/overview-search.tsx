'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Command } from 'cmdk';
import { Clock, Search } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { plain, type AvailableConnector, type InstalledConnector } from '@/components/connectors/use-connectors';
import { SmallLogo } from '@/components/small-logo';
import { Button } from '@/components/ui/button';
import { controlClasses } from '@/components/ui/input';
import { isTyping } from '@/components/ui/search-field';
import { useStoredList } from '@/lib/use-stored-list';
import { cn } from '@/lib/utils';

const RECENT_KEY = 'plugway-searches';
const RECENT_LIMIT = 4;
const RESULT_LIMIT = 8;
const LABEL = 'Buscar conector ou ferramenta';

interface Target {
  id: string;
  name: string;
  kind: 'Conector' | 'Ferramenta' | 'Não instalado';
  href: string;
  search: string;
  logo: { name: string; logoUrl: string | null; transport: InstalledConnector['installation']['transport'] };
}

/** Tudo o que a busca alcança: conectores, ferramentas e catálogo. O(ferramentas + catálogo). */
function targetsOf(installed: InstalledConnector[], available: AvailableConnector[]): Target[] {
  const own = installed.map(({ installation, name }) => ({ installation, name, logo: { name, logoUrl: installation.logoUrl, transport: installation.transport } }));
  return [
    ...own.map(({ installation, name, logo }): Target => ({ id: installation.id, name, kind: 'Conector', href: `/installations/${installation.id}`, search: plain(name), logo })),
    ...own.flatMap(({ installation, name, logo }) => (installation.tools ?? []).map((tool): Target => ({
      id: `${installation.id}/${tool.name}`, name: `${installation.slug}.${tool.name}`, kind: 'Ferramenta',
      href: `/installations/${installation.id}?q=${encodeURIComponent(tool.name)}`, search: plain(`${name} ${installation.slug} ${tool.name} ${tool.name.replace(/[_-]+/g, ' ')}`), logo,
    }))),
    ...available.map(({ template, name }): Target => ({ id: template.id, name, kind: 'Não instalado', href: `/installations/new?template=${template.id}`, search: plain(name), logo: template })),
  ];
}

/** Busca da Visão geral. Abre já com as buscas recentes e leva direto ao conector ou à ferramenta. */
export function OverviewSearch({ installed, available }: { installed: InstalledConnector[]; available: AvailableConnector[] }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [recents, saveRecents] = useStoredList(RECENT_KEY);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const targets = useMemo(() => targetsOf(installed, available), [installed, available]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || isTyping(event.target)) return;
      event.preventDefault();
      input.current?.focus();
    };
    const onPointerDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => { document.removeEventListener('keydown', onKeyDown); document.removeEventListener('pointerdown', onPointerDown); };
  }, []);

  const words = plain(query).split(/\s+/).filter(Boolean);
  const results = words.length ? targets.filter(({ search }) => words.every((word) => search.includes(word))).slice(0, RESULT_LIMIT) : [];
  const recent = recents.flatMap((id) => targets.find((target) => target.id === id) ?? []);
  const shown = words.length ? results : recent;
  const visible = open && (words.length > 0 || recent.length > 0);

  const go = (target: Target) => {
    saveRecents([target.id, ...recents.filter((id) => id !== target.id)].slice(0, RECENT_LIMIT));
    setOpen(false);
    router.push(target.href);
  };

  return (
    <Command ref={root} label={LABEL} shouldFilter={false} loop role="search" className="relative"
      onKeyDown={(event) => { if (event.key === 'Escape' && open) { event.preventDefault(); setOpen(false); } }}
      onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
      <Search className="pointer-events-none absolute left-2 top-1/2 z-10 size-4 -translate-y-1/2 text-[var(--muted)]" aria-hidden="true" />
      <Command.Input ref={input} value={query} onValueChange={(value) => { setQuery(value); setOpen(true); }} onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
        aria-label={LABEL} placeholder={LABEL} title="Atalho: /" aria-keyshortcuts="/" autoComplete="off" className={cn(controlClasses, 'h-8 pl-8 pr-2 max-lg:h-10')} />
      <AnimatePresence>
        {visible && (
          <motion.div initial={{ opacity: 0, y: -8, scaleY: 0.96 }} animate={{ opacity: 1, y: 0, scaleY: 1 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2, ease: 'easeOut' }}
            className="absolute inset-x-0 top-full z-30 mt-2 origin-top rounded-[var(--radius-card)] border border-[var(--border-field)] bg-[var(--surface)] p-2 shadow-[var(--shadow-modal)]">
            {!words.length && (
              <div className="flex items-center justify-between pl-2 text-[12px] text-[var(--muted)]">
                <span className="inline-flex items-center gap-1"><Clock className="size-3.5" aria-hidden="true" />Buscas recentes</span>
                <Button size="sm" variant="ghost" onClick={() => { saveRecents([]); input.current?.focus(); }}>Limpar</Button>
              </div>
            )}
            <Command.List label="Resultados" className="max-h-[min(60vh,360px)] overflow-y-auto">
              <Command.Empty className="p-2 text-[13px] text-[var(--muted)]">Nada encontrado.</Command.Empty>
              {shown.map((target) => (
                <Command.Item key={target.id} value={target.id} onSelect={() => go(target)}
                  className="flex min-h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] px-2 text-[13px] text-[var(--title)] data-[selected=true]:bg-[var(--selection)] max-lg:min-h-11">
                  <SmallLogo item={target.logo} />
                  <span className="min-w-0 flex-1 truncate" title={target.name}>{target.name}</span>
                  <span className="shrink-0 text-[12px] text-[var(--muted)]">{target.kind}</span>
                </Command.Item>
              ))}
            </Command.List>
          </motion.div>
        )}
      </AnimatePresence>
    </Command>
  );
}
