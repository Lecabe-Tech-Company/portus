'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search, Webhook, Wrench } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { HttpMethodBadge, InstallationStatusBadge } from '@/components/status';
import { cn } from '@/lib/utils';
import type { EndpointScopeSummary, GrantScopeEntry, GrantScopeMap, InstallationStatus, ToolSummary, Transport } from '@/lib/types';

type Item = {
  id: string;
  slug: string;
  name: string;
  transport?: Transport;
  status: InstallationStatus;
  tools?: ToolSummary[];
  endpoints?: EndpointScopeSummary[];
};

type ExpandedTab = 'tools' | 'endpoints' | null;

/** A partir de quantos itens a busca aparece. */
const SEARCH_FROM = 6;

const DEFAULT_SCOPE: GrantScopeEntry = { allowedTools: null, allowedEndpoints: null };

function ToolScopePanel({
  tools,
  allowedTools,
  onChange,
}: {
  tools: ToolSummary[];
  allowedTools: string[] | null;
  onChange: (next: string[] | null) => void;
}) {
  const [q, setQ] = useState('');
  const allNames = useMemo(() => tools.map((t) => t.name), [tools]);
  const readOnlyNames = useMemo(() => tools.filter((t) => t.readOnly).map((t) => t.name), [tools]);
  const selectedSet = useMemo(() => new Set(allowedTools ?? allNames), [allowedTools, allNames]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return tools;
    return tools.filter((t) => t.name.toLowerCase().includes(term) || (t.description ?? '').toLowerCase().includes(term));
  }, [tools, q]);

  function toggleTool(toolName: string, checked: boolean) {
    const base = allowedTools === null ? new Set(allNames) : new Set(allowedTools);
    if (checked) base.add(toolName);
    else base.delete(toolName);
    onChange([...base]);
  }

  return (
    <div className="border-t border-[var(--border)] bg-[var(--surface-footer)] px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
        <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-[var(--title)]">
          <Checkbox checked={allowedTools === null} onCheckedChange={(v) => onChange(v ? null : [...allNames])} />
          Liberar todas as tools (inclusive futuras)
        </label>
        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
          {readOnlyNames.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([...readOnlyNames])}
              className="cursor-pointer rounded border border-[var(--border)] bg-white px-2 py-0.5 font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-muted)]"
            >
              Só leitura ({readOnlyNames.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => onChange([...allNames])}
            className="cursor-pointer rounded border border-[var(--border)] bg-white px-2 py-0.5 font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-muted)]"
          >
            Marcar todas
          </button>
          <button
            type="button"
            onClick={() => onChange([])}
            className="cursor-pointer rounded border border-[var(--border)] bg-white px-2 py-0.5 font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-muted)]"
          >
            Limpar
          </button>
        </div>
      </div>

      {tools.length >= SEARCH_FROM && (
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filtrar tools por nome ou descrição"
            aria-label="Filtrar tools"
            className="h-8 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-white pl-8 pr-3 text-[12.5px] text-[var(--title)] placeholder:text-[var(--placeholder)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]"
          />
        </div>
      )}

      {allowedTools !== null && allowedTools.length === 0 && (
        <p className="mb-2 rounded border border-[var(--warning-border)] bg-[var(--warning-soft)] px-2.5 py-1.5 text-[12px] text-[var(--warning)]">
          Nenhuma tool marcada: o agente não conseguirá executar nenhuma ação neste MCP.
        </p>
      )}

      <ul className="max-h-64 divide-y divide-[var(--border)] overflow-y-auto rounded-[var(--radius-control)] border border-[var(--border)] bg-white">
        {filtered.map((t) => {
          const checked = selectedSet.has(t.name);
          return (
            <li key={t.name}>
              <label className="flex cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-[var(--surface-muted)]">
                <Checkbox className="mt-0.5" checked={checked} onCheckedChange={(v) => toggleTool(t.name, Boolean(v))} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="code-block text-[12px] font-medium text-[var(--title)]">{t.name}</span>
                    {t.readOnly && <Badge variant="positive">leitura</Badge>}
                  </span>
                  {t.description && <span className="block truncate text-[11.5px] text-[var(--muted)]">{t.description}</span>}
                </span>
              </label>
            </li>
          );
        })}
        {!filtered.length && <li className="px-3 py-4 text-center text-[12px] text-[var(--muted)]">Nenhuma tool encontrada para “{q}”.</li>}
      </ul>
    </div>
  );
}

function EndpointScopePanel({
  endpoints,
  allowedEndpoints,
  onChange,
}: {
  endpoints: EndpointScopeSummary[];
  allowedEndpoints: string[] | null;
  onChange: (next: string[] | null) => void;
}) {
  const [q, setQ] = useState('');
  const allIds = useMemo(() => endpoints.map((e) => e.id), [endpoints]);
  const getIds = useMemo(() => endpoints.filter((e) => e.method === 'GET' && e.enabled).map((e) => e.id), [endpoints]);
  const selectedSet = useMemo(() => new Set(allowedEndpoints ?? allIds), [allowedEndpoints, allIds]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return endpoints;
    return endpoints.filter((e) =>
      `${e.name} ${e.slug} ${e.method} ${e.url} ${e.service?.name ?? ''} ${e.service?.slug ?? ''}`.toLowerCase().includes(term),
    );
  }, [endpoints, q]);

  const grouped = useMemo(() => {
    const map = new Map<string, { key: string; name: string; slug: string | null; items: EndpointScopeSummary[] }>();
    for (const ep of filtered) {
      const key = ep.service?.id ?? '__unassigned__';
      const existing = map.get(key);
      if (existing) existing.items.push(ep);
      else {
        map.set(key, {
          key,
          name: ep.service?.name ?? 'Sem serviço (Avulsos)',
          slug: ep.service?.slug ?? null,
          items: [ep],
        });
      }
    }
    return [...map.values()].sort((a, b) => {
      if (a.key === '__unassigned__') return 1;
      if (b.key === '__unassigned__') return -1;
      return a.name.localeCompare(b.name, 'pt-BR');
    });
  }, [filtered]);

  const hasServices = useMemo(() => endpoints.some((e) => e.service != null), [endpoints]);

  function toggleEndpoint(id: string, checked: boolean) {
    const base = allowedEndpoints === null ? new Set(allIds) : new Set(allowedEndpoints);
    if (checked) base.add(id);
    else base.delete(id);
    onChange([...base]);
  }

  function toggleGroup(groupIds: string[], checked: boolean) {
    const base = allowedEndpoints === null ? new Set(allIds) : new Set(allowedEndpoints);
    for (const id of groupIds) {
      if (checked) base.add(id);
      else base.delete(id);
    }
    onChange([...base]);
  }

  return (
    <div className="border-t border-[var(--border)] bg-[var(--surface-footer)] px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
        <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-[var(--title)]">
          <Checkbox checked={allowedEndpoints === null} onCheckedChange={(v) => onChange(v ? null : [...allIds])} />
          Liberar todos os endpoints REST (inclusive futuros)
        </label>
        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
          {getIds.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([...getIds])}
              className="cursor-pointer rounded border border-[var(--border)] bg-white px-2 py-0.5 font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-muted)]"
            >
              Só GET ({getIds.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => onChange([...allIds])}
            className="cursor-pointer rounded border border-[var(--border)] bg-white px-2 py-0.5 font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-muted)]"
          >
            Marcar todos
          </button>
          <button
            type="button"
            onClick={() => onChange([])}
            className="cursor-pointer rounded border border-[var(--border)] bg-white px-2 py-0.5 font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-muted)]"
          >
            Limpar
          </button>
        </div>
      </div>

      {endpoints.length >= SEARCH_FROM && (
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filtrar endpoints por serviço, nome, slug, método ou URL"
            aria-label="Filtrar endpoints REST"
            className="h-8 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-white pl-8 pr-3 text-[12.5px] text-[var(--title)] placeholder:text-[var(--placeholder)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]"
          />
        </div>
      )}

      {allowedEndpoints !== null && allowedEndpoints.length === 0 && (
        <p className="mb-2 rounded border border-[var(--warning-border)] bg-[var(--warning-soft)] px-2.5 py-1.5 text-[12px] text-[var(--warning)]">
          Nenhum endpoint REST marcado: esta credencial não enxergará nem poderá chamar nenhum endpoint REST.
        </p>
      )}

      <div className="max-h-72 overflow-y-auto rounded-[var(--radius-control)] border border-[var(--border)] bg-white">
        {grouped.map((group) => {
          const groupIds = group.items.map((e) => e.id);
          const groupSelectedCount = groupIds.filter((id) => selectedSet.has(id)).length;
          const allGroupSelected = groupSelectedCount === groupIds.length;
          return (
            <div key={group.key} className="border-b border-[var(--border)] last:border-b-0">
              {hasServices && (
                <label className="flex cursor-pointer items-center gap-2 border-b border-[var(--border)] bg-[var(--surface-muted)]/60 px-3 py-1.5 text-[11.5px] font-medium text-[var(--title)]">
                  <Checkbox checked={allGroupSelected} onCheckedChange={(v) => toggleGroup(groupIds, Boolean(v))} />
                  <span className="truncate">{group.name}</span>
                  {group.slug && <span className="code-block text-[10.5px] font-normal text-[var(--muted)]">{group.slug}</span>}
                  <span className="ml-auto font-normal text-[var(--muted)]">
                    {groupSelectedCount}/{groupIds.length}
                  </span>
                </label>
              )}
              <ul className="divide-y divide-[var(--border)]">
                {group.items.map((ep) => {
                  const checked = selectedSet.has(ep.id);
                  return (
                    <li key={ep.id}>
                      <label className="flex cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-[var(--surface-muted)]">
                        <Checkbox className="mt-0.5" checked={checked} onCheckedChange={(v) => toggleEndpoint(ep.id, Boolean(v))} />
                        <HttpMethodBadge method={ep.method} />
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[12.5px] font-medium text-[var(--title)]">{ep.name}</span>
                            <span className="code-block text-[11px] text-[var(--muted)]">{ep.slug}</span>
                            {!ep.enabled && <Badge variant="neutral">Desativado</Badge>}
                          </span>
                          <span className="code-block block truncate text-[11px] text-[var(--muted)]">{ep.url}</span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
        {!filtered.length && <p className="px-3 py-4 text-center text-[12px] text-[var(--muted)]">Nenhum endpoint encontrado para “{q}”.</p>}
      </div>
    </div>
  );
}

/**
 * Escolha dos MCPs, tools e endpoints REST liberados para uma credencial (o "toolkit" daquele agente).
 * `fill`: ocupa a altura toda (página); sem ele, a lista rola dentro de uma caixa (consentimento OAuth).
 */
export function McpPicker({
  items,
  value,
  onChange,
  fill = false,
}: {
  items: Item[];
  value: GrantScopeMap;
  onChange: (next: GrantScopeMap) => void;
  fill?: boolean;
}) {
  const [q, setQ] = useState('');
  const [expanded, setExpanded] = useState<Record<string, ExpandedTab>>(() => {
    const init: Record<string, ExpandedTab> = {};
    for (const [id, entry] of Object.entries(value)) {
      if (entry.allowedEndpoints !== null) init[id] = 'endpoints';
      else if (entry.allowedTools !== null) init[id] = 'tools';
    }
    return init;
  });

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return items;
    return items.filter(
      (i) =>
        i.name.toLowerCase().includes(term) ||
        i.slug.toLowerCase().includes(term) ||
        (i.tools ?? []).some((t) => t.name.toLowerCase().includes(term)) ||
        (i.endpoints ?? []).some((e) => `${e.name} ${e.slug} ${e.url} ${e.service?.name ?? ''} ${e.service?.slug ?? ''}`.toLowerCase().includes(term)),
    );
  }, [items, q]);

  if (!items.length) return <p className="text-[13px] text-[var(--muted)]">Você ainda não instalou nenhum MCP.</p>;

  const selectedCount = Object.keys(value).length;
  const visibleIds = visible.map((i) => i.id);
  const allVisible = visible.length > 0 && visibleIds.every((id) => id in value);

  function toggleVisible(on: boolean) {
    const next: GrantScopeMap = { ...value };
    if (on) {
      for (const id of visibleIds) if (!(id in next)) next[id] = { ...DEFAULT_SCOPE };
    } else {
      for (const id of visibleIds) delete next[id];
    }
    onChange(next);
  }

  function toggleInstallation(id: string, checked: boolean) {
    const next: GrantScopeMap = { ...value };
    if (checked) next[id] = { ...DEFAULT_SCOPE };
    else delete next[id];
    onChange(next);
  }

  function setEntry(id: string, patch: Partial<GrantScopeEntry>) {
    const cur = value[id] ?? DEFAULT_SCOPE;
    onChange({ ...value, [id]: { ...cur, ...patch } });
  }

  function togglePanel(id: string, tab: 'tools' | 'endpoints') {
    setExpanded((prev) => ({ ...prev, [id]: prev[id] === tab ? null : tab }));
  }

  return (
    <div className="overflow-hidden rounded-[var(--radius-control)] border border-[var(--border)]">
      {items.length >= SEARCH_FROM && (
        <div className="relative border-b border-[var(--border)]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar MCP por nome, slug, tool ou endpoint REST"
            aria-label="Buscar MCP"
            className="h-10 w-full bg-white pl-9 pr-3 text-[13px] text-[var(--title)] placeholder:text-[var(--placeholder)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
          />
        </div>
      )}
      <label className="flex cursor-pointer items-center gap-3 border-b border-[var(--border)] bg-[var(--surface-footer)] px-3 py-2 text-[12.5px] font-medium text-[var(--title)]">
        <Checkbox checked={allVisible} onCheckedChange={(v) => toggleVisible(Boolean(v))} disabled={!visible.length} />
        {q ? `Todos os resultados (${visible.length})` : 'Todos'}
        <span className="ml-auto font-normal text-[var(--muted)]">
          {selectedCount} de {items.length} liberados
        </span>
      </label>
      <ul className={cn('divide-y divide-[var(--border)]', !fill && 'max-h-80 overflow-y-auto')}>
        {visible.map((i) => {
          const isSelected = i.id in value;
          const entry = isSelected ? value[i.id] : DEFAULT_SCOPE;
          const tools = i.tools ?? [];
          const endpoints = i.endpoints ?? [];
          const hasTools = tools.length > 0;
          const hasEndpoints = i.transport === 'builtin' && endpoints.length > 0;
          const openTab = isSelected ? expanded[i.id] ?? null : null;
          const toolsRestricted = isSelected && entry.allowedTools !== null;
          const endpointsRestricted = isSelected && entry.allowedEndpoints !== null;

          return (
            <li key={i.id} className="bg-white">
              <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 hover:bg-[var(--surface-muted)]">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                  <Checkbox checked={isSelected} onCheckedChange={(v) => toggleInstallation(i.id, Boolean(v))} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-[var(--title)]">{i.name}</span>
                    <span className="code-block block truncate text-[11.5px] text-[var(--muted)]">{i.slug}</span>
                  </span>
                </label>

                {isSelected && hasEndpoints && (
                  <button
                    type="button"
                    aria-expanded={openTab === 'endpoints'}
                    onClick={() => togglePanel(i.id, 'endpoints')}
                    className={cn(
                      'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]',
                      endpointsRestricted
                        ? entry.allowedEndpoints!.length === 0
                          ? 'border-[var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning)]'
                          : 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                        : 'border-[var(--border)] bg-white text-[var(--text)] hover:bg-[var(--surface-muted)]',
                    )}
                  >
                    <Webhook className="h-3 w-3" aria-hidden="true" />
                    {endpointsRestricted ? `${entry.allowedEndpoints!.length} de ${endpoints.length} endpoints` : `Todos (${endpoints.length} endpoints)`}
                    {openTab === 'endpoints' ? <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
                  </button>
                )}

                {isSelected && hasTools && (
                  <button
                    type="button"
                    aria-expanded={openTab === 'tools'}
                    onClick={() => togglePanel(i.id, 'tools')}
                    className={cn(
                      'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]',
                      toolsRestricted
                        ? entry.allowedTools!.length === 0
                          ? 'border-[var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning)]'
                          : 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                        : 'border-[var(--border)] bg-white text-[var(--text)] hover:bg-[var(--surface-muted)]',
                    )}
                  >
                    <Wrench className="h-3 w-3" aria-hidden="true" />
                    {toolsRestricted ? `${entry.allowedTools!.length} de ${tools.length} tools` : `Todas (${tools.length})`}
                    {openTab === 'tools' ? <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
                  </button>
                )}

                <InstallationStatusBadge status={i.status} />
              </div>

              {openTab === 'endpoints' && hasEndpoints && (
                <EndpointScopePanel
                  endpoints={endpoints}
                  allowedEndpoints={entry.allowedEndpoints}
                  onChange={(next) => setEntry(i.id, { allowedEndpoints: next })}
                />
              )}

              {openTab === 'tools' && hasTools && (
                <ToolScopePanel
                  tools={tools}
                  allowedTools={entry.allowedTools}
                  onChange={(next) => setEntry(i.id, { allowedTools: next })}
                />
              )}
            </li>
          );
        })}
        {!visible.length && <li className="px-3 py-6 text-center text-[13px] text-[var(--muted)]">Nenhum MCP encontrado para “{q}”.</li>}
      </ul>
    </div>
  );
}
