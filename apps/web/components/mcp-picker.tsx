'use client';

import { useMemo, useState } from 'react';
import { Globe, Package, Plus, Search, SlidersHorizontal, Trash2, Webhook } from 'lucide-react';
import { ConnectorToolsOffcanvas, type OffcanvasConnectorItem } from '@/components/connector-tools-offcanvas';
import { InstallationStatusBadge, TRANSPORT_LABEL } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { DataTableSection } from '@/components/ui/data-table';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type {
  EndpointScopeSummary,
  GrantScopeEntry,
  GrantScopeMap,
  InstallationStatus,
  ToolSummary,
  Transport,
} from '@/lib/types';

export interface PickerItem extends OffcanvasConnectorItem {
  status: InstallationStatus;
  toolCount?: number;
}

function ConnectorIcon({ transport }: { transport?: Transport }) {
  const Icon = transport === 'builtin' ? Webhook : transport === 'stdio' ? Package : Globe;
  return (
    <span className="grid size-8 shrink-0 place-items-center rounded-[var(--radius-control)] bg-[var(--surface-warm)] text-[var(--title)]">
      <Icon className="h-4 w-4" aria-hidden="true" />
    </span>
  );
}

/**
 * Gestão de conectores vinculados a uma credencial (ou consentimento OAuth):
 * - Largura total, sem card, mostrando apenas conectores conectados
 * - Botão "+ Conectar novo conector" no topo
 * - Clicar na contagem de ferramentas/endpoints abre o Offcanvas lateral (30%/50%) com grid de checkboxes
 */
export function McpPicker({
  items,
  value,
  onChange,
}: {
  items: PickerItem[];
  value: GrantScopeMap;
  onChange: (next: GrantScopeMap) => void;
}) {
  const [addOpen, setAddOpen] = useState(false);
  const [addSearch, setAddSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);

  const connected = useMemo(
    () => items.filter((i) => i.id in value),
    [items, value],
  );
  const available = useMemo(
    () => items.filter((i) => !(i.id in value) && i.status !== 'disabled'),
    [items, value],
  );
  const filteredAvailable = useMemo(() => {
    const q = addSearch.trim().toLowerCase();
    if (!q) return available;
    return available.filter((i) => `${i.name} ${i.slug}`.toLowerCase().includes(q));
  }, [available, addSearch]);

  const editingConnector = useMemo(
    () => items.find((i) => i.id === editingId) ?? null,
    [items, editingId],
  );

  function connectItem(item: PickerItem) {
    onChange({
      ...value,
      [item.id]: { allowedTools: null, allowedEndpoints: null },
    });
  }

  function disconnectItem(id: string) {
    const next = { ...value };
    delete next[id];
    onChange(next);
  }

  function saveScope(id: string, entry: GrantScopeEntry) {
    onChange({ ...value, [id]: entry });
  }

  function renderScopeSummary(item: PickerItem, entry: GrantScopeEntry) {
    const isBuiltin = item.transport === 'builtin' || (item.endpoints?.length ?? 0) > 0;
    const totalTools = item.tools?.length ?? item.toolCount ?? 0;
    const totalEndpoints = item.endpoints?.length ?? 0;

    const parts: string[] = [];
    if (isBuiltin && totalEndpoints > 0) {
      const n = entry.allowedEndpoints === null ? totalEndpoints : entry.allowedEndpoints.length;
      parts.push(
        entry.allowedEndpoints === null
          ? `Todos (${totalEndpoints} endpoints)`
          : `${n} / ${totalEndpoints} endpoints`,
      );
    }
    if (!isBuiltin || totalEndpoints === 0 || entry.allowedTools !== null) {
      const n = entry.allowedTools === null ? totalTools : entry.allowedTools.length;
      parts.push(
        entry.allowedTools === null
          ? `Todas (${totalTools} ferramentas)`
          : `${n} / ${totalTools} ferramentas`,
      );
    }

    const restricted = entry.allowedTools !== null || entry.allowedEndpoints !== null;
    const clickable = totalTools > 0 || totalEndpoints > 0;

    if (!clickable) {
      return <span className="text-[12px] text-[var(--muted)]">Nenhuma ferramenta descoberta</span>;
    }

    return (
      <button
        type="button"
        onClick={() => setEditingId(item.id)}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12.5px] font-medium text-[var(--title)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--surface-warm)]/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
      >
        <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
        <span className="tabular">{parts.join(' · ')}</span>
        {restricted && <Badge variant="golden">Filtrado</Badge>}
      </button>
    );
  }

  return (
    <div className="w-full space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[14.5px] font-semibold text-[var(--title)]">
            Conectores vinculados ({connected.length})
          </h2>
          <p className="text-[12.5px] text-[var(--muted)]">
            Clique na contagem de ferramentas/endpoints de um conector para abrir o painel de seleção granular.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={available.length === 0}
          onClick={() => {
            setAddSearch('');
            setAddOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" /> Conectar novo conector
        </Button>
      </div>

      {connected.length === 0 ? (
        <div className="border-y border-[var(--border)] py-8 text-center">
          <p className="text-[13.5px] font-medium text-[var(--title)]">Nenhum conector vinculado ainda</p>
          <p className="mt-1 text-[12.5px] text-[var(--muted)]">
            Clique em <strong>Conectar novo conector</strong> para liberar ferramentas e endpoints para esta credencial.
          </p>
        </div>
      ) : (
        <DataTableSection>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Conector</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Ferramentas / Endpoints liberados</TableHead>
                <TableHead className="text-right">Remover</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {connected.map((item) => {
                const entry = value[item.id] ?? { allowedTools: null, allowedEndpoints: null };
                return (
                  <TableRow key={item.id}>
                    <TableCell>
                      <div className="flex items-center gap-3">
                        <ConnectorIcon transport={item.transport} />
                        <div className="min-w-0">
                          <span className="block truncate font-semibold text-[var(--title)]">{item.name}</span>
                          <span className="code-block block truncate text-[11.5px] text-[var(--muted)]">
                            {item.slug}
                          </span>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <Badge variant="outline">
                        {item.transport ? TRANSPORT_LABEL[item.transport] : 'Conector'}
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <InstallationStatusBadge status={item.status} />
                    </TableCell>
                    <TableCell>{renderScopeSummary(item, entry)}</TableCell>
                    <TableCell className="text-right">
                      <IconButton
                        size="sm"
                        aria-label={`Desvincular ${item.name}`}
                        className="hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                        onClick={() => disconnectItem(item.id)}
                      >
                        <Trash2 />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </DataTableSection>
      )}

      {/* Modal para vincular novos conectores */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent size="md">
          <DialogHeader>
            <DialogTitle>Conectar novo conector</DialogTitle>
            <DialogDescription>
              Escolha os conectores instalados que deseja vincular a esta credencial.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-3">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]"
                aria-hidden="true"
              />
              <Input
                type="search"
                aria-label="Buscar conector disponível"
                placeholder="Buscar conector…"
                className="pl-8"
                value={addSearch}
                onChange={(e) => setAddSearch(e.target.value)}
              />
            </div>

            {filteredAvailable.length === 0 ? (
              <p className="py-6 text-center text-[13px] text-[var(--muted)]">
                Todos os conectores ativos já estão vinculados.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
                {filteredAvailable.map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <ConnectorIcon transport={item.transport} />
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-medium text-[var(--title)]">{item.name}</p>
                        <p className="code-block truncate text-[11.5px] text-[var(--muted)]">
                          {item.slug} · {item.tools?.length ?? item.toolCount ?? 0} ferramentas
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        connectItem(item);
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" /> Conectar
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
              Concluir
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Offcanvas lateral 30%/50% de ferramentas e endpoints */}
      <ConnectorToolsOffcanvas
        open={Boolean(editingConnector)}
        connector={editingConnector}
        entry={editingConnector ? (value[editingConnector.id] ?? { allowedTools: null, allowedEndpoints: null }) : null}
        onOpenChange={(open) => !open && setEditingId(null)}
        onSave={(next) => {
          if (editingConnector) saveScope(editingConnector.id, next);
        }}
      />
    </div>
  );
}
