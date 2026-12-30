'use client';

import { AnimatePresence } from 'motion/react';
import { ListRow } from '@/components/list-row';
import { KIND } from '@/components/stored-values/value-rules';
import { LoadMore } from '@/components/ui/load-more';
import { relativeTime } from '@/lib/hooks';
import type { StoredValueMetadata } from '@/lib/types';
import { useInfinite } from '@/lib/use-infinite';

const host = (origin: string) => origin.replace(/^https:\/\//, '');

/** Para onde o segredo vai, ou o próprio valor quando ele é público. */
function summary(value: StoredValueMetadata) {
  if (value.kind === 'variable') return value.value || 'Vazio';
  const [first, ...rest] = value.allowedOrigins;
  return first ? `${host(first)}${rest.length ? ` e mais ${rest.length}` : ''}` : '';
}

export function ValueList({ values, selectedId, resetKey, onSelect }: { values: StoredValueMetadata[]; selectedId: string | null; resetKey: string; onSelect: (id: string) => void }) {
  const { visible, hasMore, showMore, endRef } = useInfinite(values, { resetKey });
  return (
    <ul aria-label="Segredos e variáveis" className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
      <AnimatePresence initial={false}>
        {visible.map((value) => {
          const { icon: Icon, label } = KIND[value.kind];
          return (
            <ListRow key={value.id} mono name={value.name} selected={value.id === selectedId} onClick={() => onSelect(value.id)}
              icon={<Icon />} description={<><span className="sr-only">{label}. </span>{value.description || 'Sem descrição'}</>}
              middle={summary(value)} end={relativeTime(value.updatedAt)} />
          );
        })}
      </AnimatePresence>
      {hasMore && <li><LoadMore ref={endRef} onClick={showMore} /></li>}
    </ul>
  );
}
