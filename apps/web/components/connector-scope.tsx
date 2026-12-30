'use client';

import { useId, useMemo, type ReactNode } from 'react';
import { AccessChecklist } from '@/components/access-checklist';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { accessItems, allowedList, usesEndpoints, wordsOf, type PickerItem } from '@/lib/grant-access';
import type { GrantScopeEntry } from '@/lib/types';

/** O que uma conexão pode usar dentro de um conector: ferramentas, ou endpoints agrupados por API no Plugway REST. */
export function ConnectorScope({ item, entry, onChange, query, heading, fill }: {
  item: PickerItem;
  entry: GrantScopeEntry | undefined;
  /** `null` libera tudo, inclusive o que surgir depois. */
  onChange: (ids: string[] | null, text: string) => void;
  query: string;
  heading?: ReactNode;
  fill?: boolean;
}) {
  const futureId = useId();
  const items = useMemo(() => accessItems(item), [item]);
  const list = allowedList(item, entry);
  const allowed = useMemo(() => new Set(list ?? items.map((i) => i.id)), [list, items]);
  const words = wordsOf(item);
  const readOnly = items.filter((i) => i.readOnly);
  const partial = list !== null && items.some((i) => !allowed.has(i.id));

  return (
    <AccessChecklist
      items={items}
      allowed={allowed}
      words={words}
      query={query}
      heading={heading}
      fill={fill}
      onChange={(ids, text) => onChange(ids, text)}
      tools={(
        <>
          <span className="flex min-h-8 items-center gap-2 text-[var(--muted)]">
            <span id={futureId}>
              Liberar {words.next} automaticamente
              {/* No servidor, aceitar o que surgir vale para o conector inteiro. */}
              {partial && <span className="block text-[12px] leading-4">Ligar libera tudo</span>}
            </span>
            <Switch aria-labelledby={futureId} checked={list === null}
              onCheckedChange={(on) => onChange(on ? null : items.map((i) => i.id), on ? `${item.name}: tudo liberado, inclusive o que surgir.` : `${item.name}: ${words.many} ${words.next} ficam ${words.blocked}.`)} />
          </span>
          {!usesEndpoints(item) && readOnly.length > 0 && readOnly.length < items.length && (
            <Button type="button" variant="ghost" className="text-[var(--accent-strong)]"
              onClick={() => onChange(readOnly.map((i) => i.id), `${item.name}: só leitura.`)}>Só leitura</Button>
          )}
        </>
      )}
    />
  );
}
