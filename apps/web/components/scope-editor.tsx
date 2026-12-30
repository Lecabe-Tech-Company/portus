'use client';

import { useRef, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { ConnectorAccessList } from '@/components/connector-access-list';
import { ConnectorScope } from '@/components/connector-scope';
import { SearchField } from '@/components/ui/search-field';
import { OPEN_ENTRY, withAllowed, withoutConnector, type PickerItem } from '@/lib/grant-access';
import type { GrantScopeMap } from '@/lib/types';

/**
 * Escolha de acesso que só vale ao enviar o formulário: a lista de conectores e, ao abrir um deles, as ferramentas.
 * Cabe em coluna estreita. A tela Conexões usa as mesmas peças, com a ferramenta em outra coluna e gravação imediata.
 */
export function ScopeEditor({ items, value, onChange }: { items: PickerItem[]; value: GrantScopeMap; onChange: (next: GrantScopeMap) => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  // Religar um conector devolve o que estava escolhido nele.
  const before = useRef<GrantScopeMap>({});
  const open = items.find((item) => item.id === openId);

  function toggle(item: PickerItem, on: boolean) {
    if (on) return onChange({ ...value, [item.id]: before.current[item.id] ?? OPEN_ENTRY });
    before.current = { ...before.current, [item.id]: value[item.id] };
    onChange(withoutConnector(value, item.id));
  }

  if (!open) {
    return (
      <ConnectorAccessList items={items} scope={value} linkTrouble={false} onToggle={toggle}
        onOpen={(item) => { setQuery(''); setOpenId(item.id); }} />
    );
  }
  return (
    <div className="grid gap-3">
      <div className="flex min-w-0 items-center gap-2">
        <button type="button" autoFocus onClick={() => setOpenId(null)} className="-ml-1 inline-flex h-8 shrink-0 items-center gap-1 rounded-[var(--radius-control)] pr-2 text-[13px] font-[475] text-[var(--accent-strong)] hover:underline max-lg:h-10">
          <ChevronLeft className="size-4" aria-hidden="true" /> Conectores
        </button>
        <h3 className="min-w-0 truncate text-[14px] font-semibold text-[var(--title)]">{open.name}</h3>
      </div>
      <ConnectorScope key={open.id} item={open} entry={value[open.id]} query={query}
        heading={<SearchField label={`Buscar em ${open.name}`} value={query} onChange={setQuery} className="w-full sm:w-64 lg:w-full lg:max-w-sm" />}
        onChange={(ids) => onChange(withAllowed(value, open, ids))} />
    </div>
  );
}
