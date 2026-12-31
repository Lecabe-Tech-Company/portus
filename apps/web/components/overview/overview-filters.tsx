'use client';

import * as Popover from '@radix-ui/react-popover';
import { ListFilter } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { Segment } from '@/components/ui/segment';
import type { Grant } from '@/lib/types';
import { defaultFilters, isoDaysAgo, type OverviewFilters, type Period } from './types';

const PERIODS: { value: Period; label: string }[] = [{ value: '1', label: '24 h' }, { value: '7', label: '7 dias' }, { value: '30', label: '30 dias' }];

/** Período sempre à vista; conector, conexão e datas ficam atrás de um botão que conta quantos estão ligados. */
export function OverviewFiltersBar({ filters, onChange, connectors, grants, busy }: {
  filters: OverviewFilters;
  onChange: (filters: OverviewFilters) => void;
  connectors: { id: string; name: string }[];
  grants: Grant[];
  busy: boolean;
}) {
  const set = (patch: Partial<OverviewFilters>) => onChange({ ...filters, ...patch });
  const setDate = (patch: Pick<Partial<OverviewFilters>, 'from' | 'to'>) => set({ ...patch, period: 'custom' });
  const active = [filters.installationId, filters.grantId, filters.period === 'custom'].filter(Boolean).length;
  return (
    <>
      <Segment label="Período" value={filters.period} onChange={(period) => set({ period })} disabled={busy} options={PERIODS} />
      <Popover.Root>
        <Popover.Trigger asChild>
          <Button variant="secondary" aria-label={active ? `Filtros, ${active} em uso` : 'Filtros'} className="max-lg:h-10">
            <ListFilter aria-hidden="true" /> Filtrar{active > 0 && <span className="tabular rounded bg-[var(--accent)] px-1 text-[12px] leading-4 text-[var(--on-accent)]">{active}</span>}
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content align="end" sideOffset={8} collisionPadding={12} aria-label="Filtros"
            className="z-[70] grid w-[min(320px,calc(100vw-24px))] gap-4 rounded-[var(--radius-card)] border border-[var(--border-field)] bg-[var(--surface)] p-4 shadow-[var(--shadow-modal)] outline-none motion-safe:animate-[dialog-in_180ms_cubic-bezier(.2,.8,.2,1)]">
            <FormField id="overview-connector" label="Conector">
              <SearchSelect value={filters.installationId} onValueChange={(installationId) => set({ installationId })} className="w-full">
                <option value="">Todos os conectores</option>
                {connectors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </SearchSelect>
            </FormField>
            <FormField id="overview-connection" label="Conexão">
              <SearchSelect value={filters.grantId} onValueChange={(grantId) => set({ grantId })} className="w-full">
                <option value="">Todas as conexões</option>
                {grants.map((grant) => <option key={grant.id} value={grant.id}>{grant.revokedAt ? `${grant.name} (revogada)` : grant.name}</option>)}
              </SearchSelect>
            </FormField>
            <div className="grid grid-cols-2 gap-2">
              <FormField id="overview-from" label="De"><Input type="date" value={filters.from} min={isoDaysAgo(30)} max={filters.to} onChange={(event) => event.target.value && setDate({ from: event.target.value })} className="h-10" /></FormField>
              <FormField id="overview-to" label="Até"><Input type="date" value={filters.to} min={filters.from} max={isoDaysAgo(0)} onChange={(event) => event.target.value && setDate({ to: event.target.value })} className="h-10" /></FormField>
            </div>
            <Button variant="ghost" disabled={!active} onClick={() => onChange(defaultFilters())}>Limpar filtros</Button>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </>
  );
}
