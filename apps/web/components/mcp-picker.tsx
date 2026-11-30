'use client';

import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search, Wrench } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { InstallationStatusBadge } from '@/components/status';
import { cn } from '@/lib/utils';
import type { GrantScopeMap, InstallationStatus, ToolSummary } from '@/lib/types';

type Item = {
  id: string;
  slug: string;
  name: string;
  status: InstallationStatus;
  tools?: ToolSummary[];
};

/** A partir de quantos itens a busca aparece. */
const SEARCH_FROM = 6;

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
    // Se estava em "Todas" (null) e o usuário desmarca uma tool, muda para lista explícita sem aquela tool.
    const base = allowedTools === null ? new Set(allNames) : new Set(allowedTools);
    if (checked) base.add(toolName);
    else base.delete(toolName);
    onChange([...base]);
  }

  return (
    <div className="border-t border-[var(--border)] bg-[var(--surface-footer)] px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
        <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-[var(--title)]">
          <Checkbox
            checked={allowedTools === null}
            onCheckedChange={(v) => onChange(v ? null : [...allNames])}
          />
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
                <Checkbox
                  className="mt-0.5"
                  checked={checked}
                  onCheckedChange={(v) => toggleTool(t.name, Boolean(v))}
                />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="code-block text-[12px] font-medium text-[var(--title)]">{t.name}</span>
                    {t.readOnly && <Badge variant="positive">leitura</Badge>}
                  </span>
                  {t.description && (
                    <span className="block truncate text-[11.5px] text-[var(--muted)]">{t.description}</span>
                  )}
                </span>
              </label>
            </li>
          );
        })}
        {!filtered.length && (
          <li className="px-3 py-4 text-center text-[12px] text-[var(--muted)]">Nenhuma tool encontrada para “{q}”.</li>
        )}
      </ul>
    </div>
  );
}

/**
 * Escolha dos MCPs e tools liberados para uma credencial (o "toolkit" daquele agente).
 * `value`: mapa { [installationId]: null (todas as tools) | string[] (tools específicas) }.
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
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    // Já abre expandidos os MCPs que possuem restrição específica de tools ao editar.
    const init: Record<string, boolean> = {};
    for (const [id, allowed] of Object.entries(value)) {
      if (allowed !== null) init[id] = true;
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
        (i.tools ?? []).some((t) => t.name.toLowerCase().includes(term)),
    );
  }, [items, q]);

  if (!items.length) return <p className="text-[13px] text-[var(--muted)]">Você ainda não instalou nenhum MCP.</p>;

  const selectedCount = Object.keys(value).length;
  const visibleIds = visible.map((i) => i.id);
  const allVisible = visible.length > 0 && visibleIds.every((id) => id in value);

  function toggleVisible(on: boolean) {
    const next: GrantScopeMap = { ...value };
    if (on) {
      for (const id of visibleIds) if (!(id in next)) next[id] = null;
    } else {
      for (const id of visibleIds) delete next[id];
    }
    onChange(next);
  }

  function toggleInstallation(id: string, checked: boolean) {
    const next: GrantScopeMap = { ...value };
    if (checked) next[id] = null;
    else delete next[id];
    onChange(next);
  }

  function setTools(id: string, allowed: string[] | null) {
    onChange({ ...value, [id]: allowed });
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
            placeholder="Buscar MCP por nome, slug ou tool"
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
          const allowedTools = isSelected ? value[i.id] : null;
          const tools = i.tools ?? [];
          const hasTools = tools.length > 0;
          const isOpen = Boolean(expanded[i.id]) && isSelected && hasTools;
          const restricted = isSelected && allowedTools !== null;

          return (
            <li key={i.id} className="bg-white">
              <div className="flex flex-wrap items-center gap-2.5 px-3 py-2.5 hover:bg-[var(--surface-muted)]">
                <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                  <Checkbox
                    checked={isSelected}
                    onCheckedChange={(v) => toggleInstallation(i.id, Boolean(v))}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium text-[var(--title)]">{i.name}</span>
                    <span className="code-block block truncate text-[11.5px] text-[var(--muted)]">{i.slug}</span>
                  </span>
                </label>

                {isSelected && hasTools && (
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setExpanded((prev) => ({ ...prev, [i.id]: !prev[i.id] }))}
                    className={cn(
                      'inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border px-2 text-[11.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]',
                      restricted
                        ? allowedTools.length === 0
                          ? 'border-[var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning)]'
                          : 'border-[var(--accent)]/40 bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                        : 'border-[var(--border)] bg-white text-[var(--text)] hover:bg-[var(--surface-muted)]',
                    )}
                  >
                    <Wrench className="h-3 w-3" aria-hidden="true" />
                    {restricted ? `${allowedTools.length} de ${tools.length} tools` : `Todas (${tools.length})`}
                    {isOpen ? <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
                  </button>
                )}

                <InstallationStatusBadge status={i.status} />
              </div>

              {isOpen && (
                <ToolScopePanel
                  tools={tools}
                  allowedTools={allowedTools}
                  onChange={(next) => setTools(i.id, next)}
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
