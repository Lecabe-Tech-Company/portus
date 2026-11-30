'use client';

import { useEffect, useMemo, useState } from 'react';
import { CheckSquare, Search, Square } from 'lucide-react';
import { HttpMethodBadge } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Offcanvas,
  OffcanvasBody,
  OffcanvasContent,
  OffcanvasDescription,
  OffcanvasFooter,
  OffcanvasHeader,
  OffcanvasTitle,
} from '@/components/ui/offcanvas';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { EndpointScopeSummary, GrantScopeEntry, ToolSummary, Transport } from '@/lib/types';
import { cn } from '@/lib/utils';

export interface OffcanvasConnectorItem {
  id: string;
  slug: string;
  name: string;
  logoUrl?: string | null;
  transport?: Transport;
  tools?: ToolSummary[];
  endpoints?: EndpointScopeSummary[];
}

/**
 * Offcanvas lateral (30% em telas grandes, 50% em telas médias, 100% no celular)
 * para gerenciar ferramentas e endpoints liberados de um conector em grid com checkboxes + botão Salvar.
 */
export function ConnectorToolsOffcanvas({
  open,
  connector,
  entry,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  connector: OffcanvasConnectorItem | null;
  entry: GrantScopeEntry | null;
  onOpenChange: (open: boolean) => void;
  onSave: (next: GrantScopeEntry) => void;
}) {
  const tools = connector?.tools ?? [];
  const endpoints = connector?.endpoints ?? [];
  const isBuiltin = connector?.transport === 'builtin' || endpoints.length > 0;

  const [query, setQuery] = useState('');
  const [selectedTools, setSelectedTools] = useState<Set<string>>(new Set());
  const [selectedEndpoints, setSelectedEndpoints] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open || !connector || !entry) return;
    setQuery('');
    const allToolNames = (connector.tools ?? []).map((t) => t.name);
    const allEndpointIds = (connector.endpoints ?? []).map((e) => e.id);
    setSelectedTools(new Set(entry.allowedTools === null ? allToolNames : entry.allowedTools));
    setSelectedEndpoints(new Set(entry.allowedEndpoints === null ? allEndpointIds : entry.allowedEndpoints));
  }, [open, connector, entry]);

  const filteredTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return tools;
    return tools.filter((t) => `${t.name} ${t.description ?? ''}`.toLowerCase().includes(q));
  }, [tools, query]);

  const groupedEndpoints = useMemo(() => {
    const q = query.trim().toLowerCase();
    const visible = endpoints.filter(
      (ep) =>
        !q ||
        `${ep.name} ${ep.slug} ${ep.method} ${ep.url} ${ep.service?.name ?? ''}`.toLowerCase().includes(q),
    );
    const groups = new Map<string, { key: string; name: string; items: EndpointScopeSummary[] }>();
    for (const ep of visible) {
      const key = ep.service?.id ?? '__unassigned__';
      const name = ep.service?.name ?? 'Sem API vinculada';
      const cur = groups.get(key) ?? { key, name, items: [] };
      cur.items.push(ep);
      groups.set(key, cur);
    }
    return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [endpoints, query]);

  function toggleTool(name: string) {
    setSelectedTools((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function toggleEndpoint(id: string) {
    setSelectedEndpoints((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleApiGroup(items: EndpointScopeSummary[], selectAll: boolean) {
    setSelectedEndpoints((prev) => {
      const next = new Set(prev);
      for (const ep of items) {
        if (selectAll) next.add(ep.id);
        else next.delete(ep.id);
      }
      return next;
    });
  }

  function handleSave() {
    if (!connector) return;
    const allToolNames = tools.map((t) => t.name);
    const allEndpointIds = endpoints.map((e) => e.id);
    const allowedTools =
      allToolNames.length > 0 && selectedTools.size >= allToolNames.length
        ? null
        : [...selectedTools];
    const allowedEndpoints = isBuiltin
      ? allEndpointIds.length > 0 && selectedEndpoints.size >= allEndpointIds.length
        ? null
        : [...selectedEndpoints]
      : null;

    onSave({ allowedTools, allowedEndpoints });
    onOpenChange(false);
  }

  if (!connector) return null;

  const showBothTabs = isBuiltin && endpoints.length > 0 && tools.length > 0;
  const defaultTab = isBuiltin && endpoints.length > 0 ? 'endpoints' : 'tools';

  const ToolsGrid = (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <span className="text-[var(--muted)]">
          <strong className="tabular text-[var(--title)]">{selectedTools.size}</strong> de {tools.length} ferramentas
          liberadas
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setSelectedTools(new Set(tools.map((t) => t.name)))}
          >
            <CheckSquare className="h-3.5 w-3.5" /> Todas
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedTools(new Set())}>
            <Square className="h-3.5 w-3.5" /> Limpar
          </Button>
        </div>
      </div>

      {filteredTools.length === 0 ? (
        <p className="py-8 text-center text-[12.5px] text-[var(--muted)]">Nenhuma ferramenta encontrada.</p>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {filteredTools.map((t) => {
            const checked = selectedTools.has(t.name);
            return (
              <label
                key={t.name}
                className={cn(
                  'flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-control)] border p-2.5 transition-colors',
                  checked
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]/70'
                    : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]',
                )}
              >
                <Checkbox checked={checked} onCheckedChange={() => toggleTool(t.name)} className="mt-0.5" />
                <span className="min-w-0 flex-1">
                  <span className="code-block block break-all text-[12px] font-medium text-[var(--title)]">
                    {t.name}
                  </span>
                  {t.readOnly && (
                    <Badge variant="positive" className="mt-1">
                      leitura
                    </Badge>
                  )}
                  {t.description && (
                    <span className="mt-1 line-clamp-2 block text-[11.5px] leading-4 text-[var(--muted)]">
                      {t.description}
                    </span>
                  )}
                </span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );

  const EndpointsGrid = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
        <span className="text-[var(--muted)]">
          <strong className="tabular text-[var(--title)]">{selectedEndpoints.size}</strong> de {endpoints.length}{' '}
          endpoints liberados
        </span>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setSelectedEndpoints(new Set(endpoints.map((e) => e.id)))}
          >
            <CheckSquare className="h-3.5 w-3.5" /> Todos
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedEndpoints(new Set())}>
            <Square className="h-3.5 w-3.5" /> Limpar
          </Button>
        </div>
      </div>

      {groupedEndpoints.length === 0 ? (
        <p className="py-8 text-center text-[12.5px] text-[var(--muted)]">Nenhum endpoint encontrado.</p>
      ) : (
        groupedEndpoints.map((group) => {
          const checkedInGroup = group.items.filter((e) => selectedEndpoints.has(e.id)).length;
          const allChecked = checkedInGroup === group.items.length;
          return (
            <div key={group.key} className="space-y-2 border-t border-[var(--border)] pt-3 first:border-t-0 first:pt-0">
              <div className="flex items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-semibold text-[var(--title)]">
                  <Checkbox
                    checked={allChecked}
                    onCheckedChange={(v) => toggleApiGroup(group.items, Boolean(v))}
                  />
                  <span>{group.name}</span>
                  <span className="tabular text-[11.5px] font-normal text-[var(--muted)]">
                    ({checkedInGroup}/{group.items.length})
                  </span>
                </label>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {group.items.map((ep) => {
                  const checked = selectedEndpoints.has(ep.id);
                  return (
                    <label
                      key={ep.id}
                      className={cn(
                        'flex cursor-pointer items-start gap-2 rounded-[var(--radius-control)] border p-2.5 transition-colors',
                        checked
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/70'
                          : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]',
                      )}
                    >
                      <Checkbox checked={checked} onCheckedChange={() => toggleEndpoint(ep.id)} className="mt-0.5" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <HttpMethodBadge method={ep.method} />
                          <span className="truncate text-[12px] font-medium text-[var(--title)]">{ep.name}</span>
                        </span>
                        <span className="code-block mt-0.5 block truncate text-[11px] text-[var(--muted)]">
                          {ep.slug}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          );
        })
      )}
    </div>
  );

  return (
    <Offcanvas open={open} onOpenChange={onOpenChange}>
      <OffcanvasContent side="right">
        <OffcanvasHeader>
          <OffcanvasTitle>{connector.name}</OffcanvasTitle>
          <OffcanvasDescription>
            Selecione as ferramentas{isBuiltin ? ' e endpoints' : ''} que esta credencial pode acessar neste conector.
          </OffcanvasDescription>
        </OffcanvasHeader>

        <div className="shrink-0 border-b border-[var(--border)] px-5 py-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]"
              aria-hidden="true"
            />
            <Input
              type="search"
              aria-label="Buscar ferramentas ou endpoints"
              placeholder={isBuiltin ? 'Buscar endpoint, API ou ferramenta…' : 'Buscar ferramenta…'}
              className="pl-8"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>

        <OffcanvasBody>
          {showBothTabs ? (
            <Tabs defaultValue={defaultTab}>
              <TabsList className="mb-4">
                <TabsTrigger value="endpoints">
                  Endpoints ({selectedEndpoints.size}/{endpoints.length})
                </TabsTrigger>
                <TabsTrigger value="tools">
                  Ferramentas ({selectedTools.size}/{tools.length})
                </TabsTrigger>
              </TabsList>
              <TabsContent value="endpoints">{EndpointsGrid}</TabsContent>
              <TabsContent value="tools">{ToolsGrid}</TabsContent>
            </Tabs>
          ) : isBuiltin && endpoints.length > 0 ? (
            EndpointsGrid
          ) : (
            ToolsGrid
          )}
        </OffcanvasBody>

        <OffcanvasFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="button" onClick={handleSave}>
            Salvar permissões
          </Button>
        </OffcanvasFooter>
      </OffcanvasContent>
    </Offcanvas>
  );
}
