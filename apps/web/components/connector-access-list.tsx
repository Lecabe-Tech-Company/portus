'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { SmallLogo } from '@/components/small-logo';
import { DetailLines } from '@/components/detail-panel';
import { SearchField } from '@/components/ui/search-field';
import { Switch } from '@/components/ui/switch';
import { connectorAccess, wordsOf, type PickerItem } from '@/lib/grant-access';
import type { GrantScopeMap } from '@/lib/types';
import { cn } from '@/lib/utils';

const SEARCH_FROM = 12;
const TROUBLE = { error: 'Ver erro', needs_auth: 'Reconectar' } as const;

/** Um conector por linha: o nome abre as ferramentas, a chave liga ou desliga tudo. Liberado em parte, ela desliga, para um toque nunca ampliar o acesso. */
export function ConnectorAccessList({ items, scope, onToggle, onOpen, activeId, linkTrouble = true }: {
  items: PickerItem[];
  scope: GrantScopeMap;
  onToggle: (item: PickerItem, on: boolean) => void;
  onOpen: (item: PickerItem) => void;
  activeId?: string | null;
  /** Mostra o caminho para consertar um conector com falha. Desligue onde sair da tela perderia o que foi escolhido. */
  linkTrouble?: boolean;
}) {
  const [query, setQuery] = useState('');
  // Os liberados vêm primeiro. A ordem é a da abertura: ligar ou desligar não tira a linha do lugar.
  const [linkedFirst] = useState(() => new Set(Object.keys(scope)));
  const ordered = useMemo(() => {
    const usable = items.filter((i) => i.status !== 'disabled' || i.id in scope);
    return [...usable.filter((i) => linkedFirst.has(i.id)), ...usable.filter((i) => !linkedFirst.has(i.id))];
  }, [items, scope, linkedFirst]);
  const term = query.trim().toLowerCase();
  const shown = term ? ordered.filter((i) => `${i.name} ${i.slug}`.toLowerCase().includes(term)) : ordered;

  if (!ordered.length) {
    return <p className="border-t border-[var(--selected)] py-4 text-[13px] text-[var(--muted)]">Nenhum conector ainda. <Link href="/installations?tab=all" className="font-[475] text-[var(--accent-strong)] underline underline-offset-4">Adicionar no Marketplace</Link></p>;
  }
  return (
    <>
      {ordered.length > SEARCH_FROM && <SearchField label="Buscar conector" value={query} onChange={setQuery} className="mb-2" />}
      <DetailLines>
        {shown.map((item) => {
          const { on, total, state } = connectorAccess(item, scope[item.id]);
          const words = wordsOf(item);
          const trouble = state !== false && (item.status === 'error' || item.status === 'needs_auth') ? item.status : null;
          return (
            <li key={item.id} className="flex min-h-11 items-center gap-2 lg:min-h-9">
              <SmallLogo item={item} />
              <button type="button" aria-current={activeId === item.id ? 'true' : undefined} onClick={() => onOpen(item)} title={`Escolher ${words.many} de ${item.name}`}
                className="group flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-1 text-left hover:bg-[var(--surface-hover)] aria-[current=true]:bg-[var(--selected)] aria-[current=true]:text-[var(--on-selected)] max-lg:min-h-10">
                <span className="min-w-0 font-[475] leading-4 [overflow-wrap:anywhere]">{item.name}</span>
                <span className={cn('tabular shrink-0 text-[var(--muted)] group-aria-[current=true]:text-[var(--on-selected)]', trouble && linkTrouble && 'max-sm:sr-only')}>
                  {state === false ? '' : total === 0 ? 'Sem lista ainda' : on === total ? 'Tudo liberado' : `${on} de ${total}`}
                </span>
                <ChevronRight className="ml-auto size-4 shrink-0 text-[var(--muted)] group-aria-[current=true]:text-[var(--on-selected)]" aria-hidden="true" />
              </button>
              {trouble && linkTrouble && (
                <Link href={`/installations/${item.id}`} aria-label={`${TROUBLE[trouble]}: ${item.name}`} className="inline-flex min-h-8 shrink-0 items-center text-[12px] font-[475] text-[var(--danger)] underline underline-offset-4">{TROUBLE[trouble]}</Link>
              )}
              <Switch aria-label={item.name} checked={state} onCheckedChange={() => onToggle(item, state === false)} />
            </li>
          );
        })}
      </DetailLines>
      {!shown.length && <p role="status" className="py-4 text-[13px] text-[var(--muted)]">Nenhum conector com “{query.trim()}”.</p>}
    </>
  );
}
