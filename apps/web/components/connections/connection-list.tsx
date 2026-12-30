'use client';

import { KeyRound, LogIn } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { brokenConnectors, concernOf, kindLabel } from '@/components/connections/connection-health';
import { ListRow } from '@/components/list-row';
import { StatusBadge } from '@/components/ui/badge';
import { LoadMore } from '@/components/ui/load-more';
import { plural } from '@/lib/grant-access';
import { relativeTime } from '@/lib/hooks';
import type { Grant } from '@/lib/types';
import { useInfinite } from '@/lib/use-infinite';

export function ConnectionList({ grants, selectedId, resetKey, onSelect }: { grants: Grant[]; selectedId: string | null; resetKey: string; onSelect: (id: string) => void }) {
  const { visible, hasMore, showMore, endRef } = useInfinite(grants, { resetKey });
  return (
    <ul aria-label="Conexões" className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
      <AnimatePresence initial={false}>
        {visible.map((grant) => {
          const concern = concernOf(grant);
          const broken = brokenConnectors(grant).length;
          const connectors = plural(grant.installations.length, 'conector', 'conectores');
          return (
            <ListRow
              key={grant.id}
              icon={grant.type === 'token' ? <KeyRound /> : <LogIn />}
              name={grant.name}
              description={kindLabel(grant)}
              middle={broken ? <span title={`${broken} de ${connectors} sem responder`}><StatusBadge tone="warning" label={connectors} className="font-normal" /><span className="sr-only">, {broken} sem responder</span></span> : connectors}
              end={concern ? <StatusBadge tone={concern.tone} label={concern.short} /> : relativeTime(grant.revokedAt ?? grant.lastUsedAt)}
              selected={grant.id === selectedId}
              onClick={() => onSelect(grant.id)}
            />
          );
        })}
      </AnimatePresence>
      {hasMore && <li><LoadMore ref={endRef} onClick={showMore} /></li>}
    </ul>
  );
}
