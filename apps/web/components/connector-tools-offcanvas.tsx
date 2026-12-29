'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { HttpMethodBadge } from '@/components/status';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Offcanvas,
  OffcanvasBody,
  OffcanvasContent,
  OffcanvasDescription,
  OffcanvasFooter,
  OffcanvasHeader,
  OffcanvasTitle,
} from '@/components/ui/offcanvas';
import { SearchField } from '@/components/ui/search-field';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { EndpointScopeSummary, GrantScopeEntry, ToolSummary, Transport } from '@/lib/types';

export interface OffcanvasConnectorItem {
  id: string;
  slug: string;
  name: string;
  logoUrl?: string | null;
  transport?: Transport;
  tools?: ToolSummary[];
  endpoints?: EndpointScopeSummary[];
}

const EMPTY = 'py-8 text-center text-[13px] text-[var(--muted)]';

function SelectionBar({ text, onAll, onNone }: { text: string; onAll: () => void; onNone: () => void }) {
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[13px]">
      <span role="status" className="text-[var(--muted)]">{text}</span>
      <span className="flex gap-1">
        <Button type="button" variant="ghost" className="max-lg:h-10" onClick={onAll}>Marcar todas</Button>
        <Button type="button" variant="ghost" className="max-lg:h-10" onClick={onNone}>Limpar</Button>
      </span>
    </div>
  );
}

function CheckRow({ checked, onToggle, title, text, aside }: { checked: boolean; onToggle: () => void; title: ReactNode; text?: string; aside?: ReactNode }) {
  return (
    <li className="border-t border-[var(--border)] first:border-t-0">
      <label className="flex min-h-10 items-start gap-3 rounded-[var(--radius-control)] px-3 py-2 text-[13px] leading-5 hover:bg-[var(--surface-hover)]">
        <Checkbox checked={checked} onCheckedChange={onToggle} className="mt-px" />
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <span className="block text-[var(--title)]">{title}</span>
          {text && <span className="line-clamp-2 text-[var(--muted)]">{text}</span>}
        </span>
        {aside && <span className="shrink-0 text-[var(--muted)]">{aside}</span>}
      </label>
    </li>
  );
}

/**
 * Offcanvas lateral (30% em telas grandes, 50% em telas médias, 100% no celular)
 * para escolher as ferramentas e os endpoints de um conector que uma conexão pode usar.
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

  const toolsPanel = (
    <>
      <SelectionBar
        text={`${selectedTools.size} de ${tools.length} ferramentas`}
        onAll={() => setSelectedTools(new Set(tools.map((t) => t.name)))}
        onNone={() => setSelectedTools(new Set())}
      />
      {filteredTools.length === 0 && <p className={EMPTY}>Nenhuma ferramenta encontrada.</p>}
      <ul>
        {filteredTools.map((t) => (
          <CheckRow key={t.name} checked={selectedTools.has(t.name)} onToggle={() => toggleTool(t.name)} title={<span className="font-mono">{t.name}</span>} text={t.description} aside={t.readOnly ? 'Só lê' : undefined} />
        ))}
      </ul>
    </>
  );

  const endpointsPanel = (
    <>
      <SelectionBar
        text={`${selectedEndpoints.size} de ${endpoints.length} endpoints`}
        onAll={() => setSelectedEndpoints(new Set(endpoints.map((e) => e.id)))}
        onNone={() => setSelectedEndpoints(new Set())}
      />
      {groupedEndpoints.length === 0 && <p className={EMPTY}>Nenhum endpoint encontrado.</p>}
      {groupedEndpoints.map((group) => {
        const checkedInGroup = group.items.filter((e) => selectedEndpoints.has(e.id)).length;
        return (
          <section key={group.key} aria-label={group.name} className="mt-4">
            <label className="flex min-h-10 items-center gap-3 px-3 text-[13px] font-semibold text-[var(--title)]">
              <Checkbox
                checked={checkedInGroup === 0 ? false : checkedInGroup === group.items.length ? true : 'indeterminate'}
                onCheckedChange={(v) => toggleApiGroup(group.items, v === true)}
              />
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{group.name}</span>
              <span className="tabular font-normal text-[var(--muted)]">{checkedInGroup} de {group.items.length}</span>
            </label>
            <ul>
              {group.items.map((ep) => (
                <CheckRow key={ep.id} checked={selectedEndpoints.has(ep.id)} onToggle={() => toggleEndpoint(ep.id)} title={ep.name} text={ep.slug} aside={<HttpMethodBadge method={ep.method} />} />
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );

  return (
    <Offcanvas open={open} onOpenChange={onOpenChange}>
      <OffcanvasContent side="right">
        <OffcanvasHeader>
          <OffcanvasTitle>{connector.name}</OffcanvasTitle>
          <OffcanvasDescription>
            Escolha as ferramentas{isBuiltin ? ' e os endpoints' : ''} que esta conexão pode usar.
          </OffcanvasDescription>
        </OffcanvasHeader>

        <div className="shrink-0 border-b border-[var(--border)] px-5 py-3">
          <SearchField label={isBuiltin ? 'Buscar endpoint, API ou ferramenta' : 'Buscar ferramenta'} value={query} onChange={setQuery} />
        </div>

        <OffcanvasBody>
          {showBothTabs ? (
            <Tabs defaultValue={defaultTab}>
              <TabsList className="mb-4" aria-label="O que liberar">
                <TabsTrigger value="endpoints">
                  Endpoints <span className="tabular font-normal text-[var(--muted)]">{selectedEndpoints.size}</span>
                </TabsTrigger>
                <TabsTrigger value="tools">
                  Ferramentas <span className="tabular font-normal text-[var(--muted)]">{selectedTools.size}</span>
                </TabsTrigger>
              </TabsList>
              <TabsContent value="endpoints">{endpointsPanel}</TabsContent>
              <TabsContent value="tools">{toolsPanel}</TabsContent>
            </Tabs>
          ) : isBuiltin && endpoints.length > 0 ? (
            endpointsPanel
          ) : (
            toolsPanel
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
