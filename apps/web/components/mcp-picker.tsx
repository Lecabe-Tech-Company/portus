'use client';

import { Checkbox } from '@/components/ui/checkbox';
import { InstallationStatusBadge } from '@/components/status';
import type { InstallationStatus } from '@/lib/types';

type Item = { id: string; slug: string; name: string; status: InstallationStatus };

/** Escolha dos MCPs liberados para uma credencial (o "toolkit" daquele agente). */
export function McpPicker({ items, selected, onChange }: { items: Item[]; selected: string[]; onChange: (ids: string[]) => void }) {
  const all = items.length > 0 && selected.length === items.length;
  if (!items.length) return <p className="text-[13px] text-[var(--muted)]">Você ainda não instalou nenhum MCP.</p>;
  return (
    <div className="overflow-hidden rounded-[var(--radius-control)] border border-[var(--border)]">
      <label className="flex cursor-pointer items-center gap-3 border-b border-[var(--border)] bg-[var(--surface-footer)] px-3 py-2 text-[12.5px] font-medium text-[var(--title)]">
        <Checkbox checked={all} onCheckedChange={(v) => onChange(v ? items.map((i) => i.id) : [])} />
        Todos ({selected.length}/{items.length})
      </label>
      <ul className="max-h-64 divide-y divide-[var(--border)] overflow-y-auto">
        {items.map((i) => (
          <li key={i.id}>
            <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-[var(--surface-muted)]">
              <Checkbox
                checked={selected.includes(i.id)}
                onCheckedChange={(v) => onChange(v ? [...selected, i.id] : selected.filter((s) => s !== i.id))}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-[var(--title)]">{i.name}</span>
                <span className="code-block block text-[11.5px] text-[var(--muted)]">{i.slug}</span>
              </span>
              <InstallationStatusBadge status={i.status} />
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
