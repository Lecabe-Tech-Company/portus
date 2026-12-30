'use client';

import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { LoadMore } from '@/components/ui/load-more';
import { useInfinite } from '@/lib/use-infinite';
import { endpointMatches, fold, relativePath, type ApiGroup } from './model';

const RESULTS_PAGE = 30;

/** Busca em todas as APIs ao mesmo tempo: o endpoint aparece com a API e a instância de onde vem. */
export function EndpointResults({ groups, query }: { groups: ApiGroup[]; query: string }) {
  const term = fold(query);
  const found = groups.flatMap((group) => group.instances.flatMap((instance) => instance.endpoints
    .filter((endpoint) => endpointMatches(endpoint, term))
    .map((endpoint) => ({ endpoint, path: relativePath(endpoint.url, instance.service?.baseUrl), where: group.kind === 'definition' ? `${group.name}, ${instance.label}` : group.name }))));
  const { visible, hasMore, showMore, endRef } = useInfinite(found, { size: RESULTS_PAGE, resetKey: term });
  if (!found.length) return null;
  return (
    <section aria-label="Endpoints encontrados" className="mt-8">
      <h2 className="text-[16px] leading-6 text-[var(--title)]">{found.length === 1 ? '1 endpoint' : `${found.length} endpoints`}</h2>
      <ul className="mt-2">
        {visible.map(({ endpoint, path, where }) => (
          <li key={endpoint.id} className="border-t border-[var(--border)]">
            <Link href={`/endpoints/${endpoint.id}`} className="flex min-h-12 items-center gap-3 rounded-[var(--radius-control)] px-2 py-1 hover:bg-[var(--surface-hover)]">
              <span className="w-14 shrink-0 font-mono text-[12px] text-[var(--muted)]">{endpoint.method}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-[475] leading-5 text-[var(--title)] [overflow-wrap:anywhere]">{endpoint.name}</span>
                <span className="block truncate font-mono text-[11px] leading-4 text-[var(--muted)]">{path}</span>
              </span>
              <span className="max-w-[40%] shrink-0 text-right text-[13px] text-[var(--muted)]">{where}{!endpoint.enabled && <span className="block">Rascunho</span>}</span>
              <ChevronRight className="size-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
      {hasMore && <LoadMore ref={endRef} onClick={showMore} />}
    </section>
  );
}
