'use client';

import { ScopeEditor } from '@/components/scope-editor';
import type { PickerItem } from '@/lib/grant-access';
import type { GrantScopeMap } from '@/lib/types';

export type { PickerItem } from '@/lib/grant-access';

/** Conectores que um agente poderá usar, no consentimento OAuth. */
export function McpPicker({ items, value, onChange }: { items: PickerItem[]; value: GrantScopeMap; onChange: (next: GrantScopeMap) => void }) {
  const linked = items.filter((item) => item.id in value).length;
  return (
    <section aria-labelledby="conectores-liberados">
      <h2 id="conectores-liberados" className="mb-2 text-[14px] leading-5 text-[var(--title)]">Conectores liberados <span className="tabular font-normal text-[var(--muted)]">{linked}</span></h2>
      <ScopeEditor items={items} value={value} onChange={onChange} />
    </section>
  );
}
