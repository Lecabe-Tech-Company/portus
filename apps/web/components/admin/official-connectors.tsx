'use client';

import { useState } from 'react';
import { Check, CircleAlert, SearchX, TriangleAlert } from 'lucide-react';
import { Breakable } from '@/components/breakable';
import { CopyButton } from '@/components/copy-button';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { StatusBadge } from '@/components/ui/badge';
import { Segment } from '@/components/ui/segment';
import { SkeletonRows } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

type OfficialStatus = { slug: string; name: string; provider: string; envVars: string[]; automatic: boolean; credentials: boolean; pinned: boolean; available: boolean };
type Filter = 'all' | 'available' | 'hidden';

/** Uma condição do caminho até o catálogo, com o traço que leva à próxima. */
function Step({ done, label }: { done: boolean; label: string }) {
  const Icon = done ? Check : CircleAlert;
  return (
    <span className={cn('flex min-w-0 items-center gap-1 text-[13px] sm:flex-1', done ? 'text-[var(--positive)]' : 'text-[var(--warning)]')}>
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      {label}
      <span aria-hidden="true" className={cn('mx-2 hidden h-0.5 min-w-4 flex-1 sm:block', done ? 'bg-[var(--positive-border)]' : 'bg-[var(--border-field)]')} />
    </span>
  );
}

function OfficialRow({ connector: c }: { connector: OfficialStatus }) {
  return (
    <li className="grid items-center gap-x-6 gap-y-1 py-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <span className="text-[14px] font-semibold text-[var(--title)] [overflow-wrap:anywhere]">{c.name}</span>
        {c.provider !== c.name && <span className="text-[13px] text-[var(--muted)]">{c.provider}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:flex-nowrap sm:gap-x-0">
        <Step done={c.credentials} label={c.automatic ? 'Acesso automático' : c.credentials ? 'Credenciais prontas' : 'Faltam credenciais'} />
        <Step done={c.pinned} label={c.pinned ? 'Emissor fixado' : 'Emissor não fixado'} />
        <StatusBadge tone={c.available ? 'positive' : 'neutral'} label={c.available ? 'No catálogo' : 'Oculto'} className="sm:w-28" />
      </div>
    </li>
  );
}

/** RN-OC-046: conectores oficiais e o que falta para cada um aparecer no catálogo deste ambiente. */
export function OfficialConnectors({ query }: { query: string }) {
  const { data, error, loading, reload } = useApi<OfficialStatus[]>('/admin/official-connectors');
  const [filter, setFilter] = useState<Filter>('all');
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !data) return <SkeletonRows count={8} rowHeight={48} />;

  const missing = [...new Set(data.filter((c) => !c.credentials).flatMap((c) => c.envVars))];
  const available = data.filter((c) => c.available).length;
  const needle = query.trim().toLocaleLowerCase('pt-BR');
  const rows = data.filter((c) => (filter === 'all' || c.available === (filter === 'available')) && `${c.name} ${c.provider}`.toLocaleLowerCase('pt-BR').includes(needle));
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Segment label="Situação" value={filter} onChange={setFilter} className="self-start"
        options={[{ value: 'all', label: 'Todos', count: data.length }, { value: 'available', label: 'No catálogo', count: available }, { value: 'hidden', label: 'Ocultos', count: data.length - available }]} />
      <div className="min-h-0 flex-1 overflow-y-auto pr-1 [scrollbar-width:thin]">
        {missing.length > 0 && filter !== 'available' && (
          <section className="mb-2 rounded-[var(--radius-tile)] bg-[var(--warning-soft)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-[14px] leading-5 text-[var(--title)]"><TriangleAlert className="size-4 shrink-0 text-[var(--warning)]" aria-hidden="true" /> Variáveis que faltam neste ambiente</h2>
              <CopyButton value={missing.join('\n')} label="Copiar nomes" />
            </div>
            <p className="code-block mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[var(--text)]">{missing.map((name) => <span key={name} className="[overflow-wrap:anywhere]"><Breakable value={name} /></span>)}</p>
          </section>
        )}
        {rows.length ? <ul className="divide-y divide-[var(--border)]">{rows.map((c) => <OfficialRow key={c.slug} connector={c} />)}</ul>
          : <EmptyState icon={SearchX} title="Nenhum conector aqui" description="Mude a busca ou o filtro para ver os outros." />}
      </div>
    </div>
  );
}
