'use client';

import { useMemo, useState } from 'react';
import { Plus, Search, X } from 'lucide-react';
import { ConnectorLogo } from '@/components/connector-logo';
import { GroupedPicker, type PickItem } from '@/components/grouped-picker';
import type { PickerItem } from '@/components/mcp-picker';
import { HttpMethodBadge } from '@/components/status';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { categorize, endpointCategory, toolRisk } from '@/lib/categorize';
import type { GrantScopeEntry, GrantScopeMap } from '@/lib/types';
import { cn } from '@/lib/utils';

const ALL: GrantScopeEntry = { allowedTools: null, allowedEndpoints: null };

function usesEndpoints(item: PickerItem) {
  return item.transport === 'builtin' || (item.endpoints?.length ?? 0) > 0;
}

/** Itens selecionáveis do conector: endpoints (REST nativo) ou tools, já agrupados por categoria. */
function pickItems(item: PickerItem): PickItem[] {
  if (usesEndpoints(item)) {
    return (item.endpoints ?? []).map((ep) => ({
      id: ep.id, label: ep.name, description: `${ep.method} ${ep.url}`,
      group: ep.service?.name ? `${ep.service.name} · ${endpointCategory(ep.url)}` : endpointCategory(ep.url),
      tag: <HttpMethodBadge method={ep.method} />,
    }));
  }
  const groups = categorize(item.tools ?? [], (t) => t.name);
  return [...groups].flatMap(([group, list]) => list.map((t) => ({
    id: t.name, label: t.name, description: t.description, group, risk: toolRisk(t.name, t.readOnly), mono: true,
  })));
}

function allowedOf(item: PickerItem, entry: GrantScopeEntry, items: PickItem[]): string[] {
  const list = usesEndpoints(item) ? entry.allowedEndpoints : entry.allowedTools;
  return list === null ? items.map((i) => i.id) : list;
}

/**
 * UX-01: escopo da credencial em mestre-detalhe, na própria página (sem offcanvas).
 * Conectores vinculados à esquerda com x/y liberadas; tools ou endpoints do conector à direita, agrupados.
 */
export function ScopeEditor({ items, value, onChange }: { items: PickerItem[]; value: GrantScopeMap; onChange: (next: GrantScopeMap) => void }) {
  const connected = useMemo(() => items.filter((i) => i.id in value), [items, value]);
  const available = useMemo(() => items.filter((i) => !(i.id in value) && i.status !== 'disabled'), [items, value]);
  const [activeId, setActiveId] = useState<string | null>(() => connected[0]?.id ?? null);
  const active = connected.find((i) => i.id === activeId) ?? connected[0] ?? null;
  const [addOpen, setAddOpen] = useState(false);
  const [addSearch, setAddSearch] = useState('');

  const activeItems = useMemo(() => (active ? pickItems(active) : []), [active]);
  const entry = active ? value[active.id] ?? ALL : ALL;
  const selected = active ? allowedOf(active, entry, activeItems) : [];

  function setSelection(ids: string[]) {
    if (!active) return;
    // Tudo marcado volta a "todas" (inclui as que o conector ganhar depois), como antes.
    const list = ids.length === activeItems.length ? null : ids;
    onChange({ ...value, [active.id]: usesEndpoints(active) ? { ...entry, allowedEndpoints: list } : { ...entry, allowedTools: list } });
  }

  function counts(item: PickerItem) {
    const all = pickItems(item);
    return { on: allowedOf(item, value[item.id] ?? ALL, all).length, total: all.length };
  }

  const q = addSearch.trim().toLowerCase();
  const filtered = available.filter((i) => !q || `${i.name} ${i.slug}`.toLowerCase().includes(q));

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(220px,280px)_minmax(0,1fr)]">
        {/* Conectores vinculados */}
        <aside className="flex min-h-0 flex-col rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)]">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
            <span className="text-[13px] font-semibold text-[var(--title)]">Conectores ({connected.length})</span>
            <Button type="button" size="sm" variant="outline" disabled={!available.length} onClick={() => { setAddSearch(''); setAddOpen(true); }}>
              <Plus className="size-3.5" /> Vincular
            </Button>
          </div>
          {connected.length === 0 ? (
            <p className="p-4 text-[13px] text-[var(--muted)]">Nenhum conector vinculado. Use <strong>Vincular</strong> para liberar tools a esta credencial.</p>
          ) : (
            <>
            <div className="flex items-center gap-2 p-2 lg:hidden">
              {/* UX-01: no celular, seletor em vez de faixa com rolagem lateral. */}
              <label className="min-w-0 flex-1">
                <span className="sr-only">Conector</span>
                <select
                  className="h-10 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px]"
                  value={active?.id ?? ''}
                  onChange={(e) => setActiveId(e.target.value)}
                >
                  {connected.map((item) => {
                    const c = counts(item);
                    const broken = item.status === 'error' || item.status === 'needs_auth';
                    return <option key={item.id} value={item.id}>{item.name} ({c.on}/{c.total}){broken ? ' · precisa de atenção' : ''}</option>;
                  })}
                </select>
              </label>
              {active && (
                <Button type="button" size="sm" variant="outline" aria-label={`Desvincular ${active.name}`} onClick={() => { const next = { ...value }; delete next[active.id]; onChange(next); }}>
                  <X className="size-3.5" /> Desvincular
                </Button>
              )}
            </div>
            <ul className="relative min-h-0 flex-1 overflow-y-auto p-1 max-lg:hidden">
              {connected.map((item) => {
                const c = counts(item);
                const isActive = item.id === active?.id;
                const broken = item.status === 'error' || item.status === 'needs_auth';
                return (
                  <li key={item.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => setActiveId(item.id)}
                      aria-current={isActive ? 'true' : undefined}
                      className={cn('flex w-full items-center gap-2.5 rounded-md px-2 py-2 pr-8 text-left', isActive ? 'bg-[var(--surface-warm)]' : 'hover:bg-[var(--surface-muted)]')}
                    >
                      <ConnectorLogo logoUrl={item.logoUrl} name={item.name} transport={item.transport} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 truncate text-[13px] font-medium text-[var(--title)]">
                          {item.name}
                          {broken && <span className="size-1.5 shrink-0 rounded-full bg-[var(--danger)]" title={item.status === 'needs_auth' ? 'Precisa reconectar' : 'Com erro'} />}
                        </span>
                        <span className="mt-1 flex items-center gap-2">
                          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--surface-muted)]" aria-hidden="true">
                            <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${c.total ? (c.on / c.total) * 100 : 0}%` }} />
                          </span>
                          <span className="shrink-0 tabular-nums text-[11.5px] text-[var(--muted)]">{c.on}/{c.total}</span>
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Desvincular ${item.name}`}
                      title="Desvincular desta credencial"
                      onClick={() => {
                        const next = { ...value };
                        delete next[item.id];
                        onChange(next);
                      }}
                      className="absolute right-1.5 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-[var(--muted)] opacity-60 hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] hover:opacity-100 focus-visible:opacity-100"
                    >
                      <X className="size-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
            </>
          )}
        </aside>

        {/* Tools/endpoints do conector ativo */}
        <section className="flex min-h-0 min-w-0 flex-col gap-2" aria-label={active ? `Liberações de ${active.name}` : 'Liberações'}>
          {active ? (
            <>
              <p className="text-[12.5px] text-[var(--muted)]">
                {usesEndpoints(active) ? 'Endpoints' : 'Tools'} de <strong className="text-[var(--title)]">{active.name}</strong> que esta credencial pode usar.
                {(usesEndpoints(active) ? entry.allowedEndpoints : entry.allowedTools) === null && ' Todas liberadas, inclusive as que o conector ganhar depois.'}
              </p>
              <GroupedPicker
                key={active.id}
                items={activeItems}
                selected={selected}
                onChange={setSelection}
                noun={usesEndpoints(active) ? 'endpoints' : 'tools'}
                searchLabel={usesEndpoints(active) ? 'Buscar endpoint' : 'Buscar tool'}
                emptyText="Este conector ainda não descobriu nenhuma tool. Atualize o conector na página dele."
                toolbar={!usesEndpoints(active) && (
                  <>
                    <Button type="button" size="sm" variant="outline" onClick={() => setSelection(activeItems.filter((i) => i.risk === 'read').map((i) => i.id))}>Só leitura</Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setSelection(activeItems.map((i) => i.id))}>Tudo</Button>
                    <Button type="button" size="sm" variant="outline" onClick={() => setSelection([])}>Nada</Button>
                  </>
                )}
              />
            </>
          ) : (
            <div className="grid flex-1 place-items-center rounded-[var(--radius-control)] border border-dashed border-[var(--border)] p-6 text-center text-[13px] text-[var(--muted)]">
              Vincule um conector para escolher as tools liberadas.
            </div>
          )}
        </section>
      </div>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Vincular conector</DialogTitle>
            <DialogDescription>Escolha os conectores instalados que esta credencial pode usar.</DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-[var(--placeholder)]" aria-hidden="true" />
              <Input type="search" aria-label="Buscar conector" placeholder="Buscar conector…" className="pl-8" value={addSearch} onChange={(e) => setAddSearch(e.target.value)} />
            </div>
            {filtered.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-[var(--muted)]">Todos os conectores ativos já estão vinculados.</p>
            ) : (
              <ul className="max-h-[50dvh] divide-y divide-[var(--border)] overflow-y-auto border-y border-[var(--border)]">
                {filtered.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <ConnectorLogo logoUrl={item.logoUrl} name={item.name} transport={item.transport} />
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-medium text-[var(--title)]">{item.name}</p>
                        <p className="truncate text-[11.5px] text-[var(--muted)]">{item.tools?.length ?? item.toolCount ?? 0} tools · entra com todas liberadas</p>
                      </div>
                    </div>
                    <Button type="button" size="sm" onClick={() => { onChange({ ...value, [item.id]: ALL }); setActiveId(item.id); setAddOpen(false); }}>
                      <Plus className="size-3.5" /> Vincular
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>Fechar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
