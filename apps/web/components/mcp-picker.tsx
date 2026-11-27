'use client';

import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { InstallationStatusBadge } from '@/components/status';
import { cn } from '@/lib/utils';
import type { InstallationStatus } from '@/lib/types';

type Item = { id: string; slug: string; name: string; status: InstallationStatus };

/** A partir de quantos MCPs a busca aparece. */
const SEARCH_FROM = 6;

/**
 * Escolha dos MCPs liberados para uma credencial (o "toolkit" daquele agente).
 * `fill`: ocupa a altura toda (página); sem ele, a lista rola dentro de uma caixa (consentimento OAuth).
 */
export function McpPicker({
  items,
  selected,
  onChange,
  fill = false,
}: {
  items: Item[];
  selected: string[];
  onChange: (ids: string[]) => void;
  fill?: boolean;
}) {
  const [q, setQ] = useState('');
  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return items;
    return items.filter((i) => i.name.toLowerCase().includes(term) || i.slug.toLowerCase().includes(term));
  }, [items, q]);

  if (!items.length) return <p className="text-[13px] text-[var(--muted)]">Você ainda não instalou nenhum MCP.</p>;

  const visibleIds = visible.map((i) => i.id);
  const allVisible = visible.length > 0 && visibleIds.every((id) => selected.includes(id));

  function toggleVisible(on: boolean) {
    const rest = selected.filter((id) => !visibleIds.includes(id));
    onChange(on ? [...rest, ...visibleIds] : rest);
  }

  return (
    <div className="overflow-hidden rounded-[var(--radius-control)] border border-[var(--border)]">
      {items.length >= SEARCH_FROM && (
        <div className="relative border-b border-[var(--border)]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar MCP por nome ou slug"
            aria-label="Buscar MCP"
            className="h-10 w-full bg-white pl-9 pr-3 text-[13px] text-[var(--title)] placeholder:text-[var(--placeholder)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
          />
        </div>
      )}
      <label className="flex cursor-pointer items-center gap-3 border-b border-[var(--border)] bg-[var(--surface-footer)] px-3 py-2 text-[12.5px] font-medium text-[var(--title)]">
        <Checkbox checked={allVisible} onCheckedChange={(v) => toggleVisible(Boolean(v))} disabled={!visible.length} />
        {q ? `Todos os resultados (${visible.length})` : 'Todos'}
        <span className="ml-auto font-normal text-[var(--muted)]">
          {selected.length} de {items.length} liberados
        </span>
      </label>
      <ul className={cn('divide-y divide-[var(--border)]', !fill && 'max-h-64 overflow-y-auto')}>
        {visible.map((i) => (
          <li key={i.id}>
            <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-[var(--surface-muted)]">
              <Checkbox
                checked={selected.includes(i.id)}
                onCheckedChange={(v) => onChange(v ? [...selected, i.id] : selected.filter((s) => s !== i.id))}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-[var(--title)]">{i.name}</span>
                <span className="code-block block truncate text-[11.5px] text-[var(--muted)]">{i.slug}</span>
              </span>
              <InstallationStatusBadge status={i.status} />
            </label>
          </li>
        ))}
        {!visible.length && <li className="px-3 py-6 text-center text-[13px] text-[var(--muted)]">Nenhum MCP encontrado para “{q}”.</li>}
      </ul>
    </div>
  );
}
