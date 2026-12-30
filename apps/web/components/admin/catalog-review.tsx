'use client';

import { useEffect, useState } from 'react';
import { PackageCheck, SearchX } from 'lucide-react';
import { TemplateDetail } from '@/components/admin/template-detail';
import { TEMPLATE_STATUS } from '@/components/admin/template-status';
import { ConnectorLogo } from '@/components/connector-logo';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { StatusBadge } from '@/components/ui/badge';
import { LoadMore } from '@/components/ui/load-more';
import { Segment } from '@/components/ui/segment';
import { SkeletonRows } from '@/components/ui/skeleton';
import { SplitView } from '@/components/ui/split-view';
import { relativeTime, useApi } from '@/lib/hooks';
import type { Template } from '@/lib/types';
import { useInfinite } from '@/lib/use-infinite';

type Filter = Template['status'] | 'all';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'pending', label: 'Em revisão' },
  { value: 'approved', label: 'Aprovados' },
  { value: 'rejected', label: 'Recusados' },
  { value: 'all', label: 'Todos' },
];

const EMPTY_TEXT: Record<Filter, { title: string; description: string }> = {
  pending: { title: 'Fila em dia', description: 'Quando alguém enviar um conector ao catálogo, ele aparece aqui para você conferir.' },
  approved: { title: 'Nenhum conector aprovado', description: 'Os conectores que você aprovar ficam nesta lista.' },
  rejected: { title: 'Nenhum conector recusado', description: 'Os recusados ficam aqui, com o motivo.' },
  all: { title: 'Catálogo vazio', description: 'Os conectores enviados e os oficiais aparecem aqui.' },
};

function TemplateRow({ template: t, selected, showStatus, onSelect }: { template: Template; selected: boolean; showStatus: boolean; onSelect: () => void }) {
  const { tone, label } = TEMPLATE_STATUS[t.status];
  return (
    <button type="button" onClick={onSelect} aria-current={selected ? 'true' : undefined}
      className="flex min-h-14 w-full items-center gap-3 rounded-[var(--radius-control)] px-3 py-2 text-left hover:bg-[var(--surface-hover)] focus-visible:-outline-offset-2 lg:aria-[current=true]:bg-[var(--selected)] lg:aria-[current=true]:text-[var(--on-selected)]">
      <ConnectorLogo logoUrl={t.logoUrl} name={t.name} transport={t.transport} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-semibold text-[var(--title)]">{t.name}</span>
        <span className="block truncate text-[13px]">{t.author?.name ?? 'Plugway'}, {relativeTime(t.createdAt)}</span>
      </span>
      {showStatus && <StatusBadge tone={tone} label={label} className="max-sm:hidden" />}
    </button>
  );
}

/** Fila do catálogo: a lista de um lado, o que conferir do outro. */
export function CatalogReview({ query, detailOpen, onDetailOpenChange, onChanged }: {
  query: string;
  /** No celular o detalhe ocupa a tela; quem controla é a página, que esconde os números. */
  detailOpen: boolean;
  onDetailOpenChange: (open: boolean) => void;
  onChanged: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('pending');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { data, error, loading, reload } = useApi<Template[]>(`/admin/templates${filter === 'all' ? '' : `?status=${filter}`}`);
  const needle = query.trim().toLocaleLowerCase('pt-BR');
  const found = (data ?? []).filter((t) => !needle || `${t.name} ${t.slug} ${t.author?.name ?? ''} ${t.author?.email ?? ''}`.toLocaleLowerCase('pt-BR').includes(needle));
  const { visible, hasMore, showMore, endRef } = useInfinite(found, { resetKey: `${filter} ${needle}` });
  const selected = found.find((t) => t.id === selectedId) ?? found[0];
  const nothingToShow = Boolean(error) || (!loading && !selected);

  // Sem item aberto não há botão de voltar: a página precisa mostrar as abas de novo.
  useEffect(() => {
    if (detailOpen && nothingToShow) onDetailOpenChange(false);
  }, [detailOpen, nothingToShow, onDetailOpenChange]);

  async function changed() {
    onDetailOpenChange(false);
    await reload();
    onChanged();
  }

  const filters = (
    <Segment label="Situação" options={FILTERS} value={filter} onChange={(next) => { setFilter(next); setSelectedId(null); }} className="self-start" />
  );

  if (error) return <div className="grid gap-4">{filters}<ErrorState message={error} onRetry={reload} /></div>;
  if (!loading && !found.length) {
    const text = needle ? { title: 'Nada com esse nome', description: 'Procure pelo nome do conector ou de quem enviou.' } : EMPTY_TEXT[filter];
    return <div className="flex flex-col">{filters}<EmptyState icon={needle ? SearchX : PackageCheck} {...text} className="sm:py-16" /></div>;
  }

  const list = (
    <>
      {filters}
      <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1 [scrollbar-width:thin]">
        {loading ? <SkeletonRows count={6} /> : (
          <ul className="grid gap-1">
            {visible.map((t) => (
              <li key={t.id}>
                <TemplateRow template={t} selected={t.id === selected?.id} showStatus={filter === 'all'} onSelect={() => { setSelectedId(t.id); onDetailOpenChange(true); }} />
              </li>
            ))}
          </ul>
        )}
        {hasMore && <LoadMore ref={endRef} onClick={showMore} />}
      </div>
    </>
  );
  return (
    <SplitView list={list} detailKey={selected?.id ?? 'carregando'} detailOpen={detailOpen && Boolean(selected)} onBack={() => onDetailOpenChange(false)}
      detail={selected ? <TemplateDetail template={selected} onChanged={changed} /> : <SkeletonRows count={4} />} />
  );
}
