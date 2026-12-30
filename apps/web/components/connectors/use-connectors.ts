'use client';

import { useMemo } from 'react';
import { byUrgency, connectorHealth, needsAttention, type ConnectorHealth } from '@/components/connector/health';
import { INSTALLATION_STATUS_LABEL, TRANSPORT_LABEL } from '@/components/status';
import { useApi } from '@/lib/hooks';
import type { InstallationSummary, Template, Usage } from '@/lib/types';

export const NO_CATEGORY = 'Sem categoria';
export type ConnectorTab = 'all' | 'installed' | 'available';

export interface InstalledConnector {
  kind: 'installed';
  key: string;
  name: string;
  category: string;
  installation: InstallationSummary;
  /** Item do catálogo de onde veio. Falta em conector por URL. */
  template?: Template;
  health: ConnectorHealth;
  calls: number;
  topTools: { tool: string; calls: number }[];
  searchable: string;
}

export interface AvailableConnector {
  kind: 'available';
  key: string;
  name: string;
  category: string;
  template: Template;
  searchable: string;
}

export type ConnectorItem = InstalledConnector | AvailableConnector;

export const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim();
const searchText = (...parts: (string | null | undefined)[]) => plain(parts.filter(Boolean).join(' '));

const POLL_MS = 15_000;
/** O uso muda devagar, mas decide quem aparece como instável. */
const USAGE_POLL_MS = 60_000;

/** Junta o que está instalado, o catálogo e o uso da semana. O(instalados + catálogo). */
export function useConnectors() {
  const installations = useApi<InstallationSummary[]>('/installations', { pollMs: POLL_MS });
  const catalog = useApi<Template[]>('/catalog');
  // O uso só define tamanho e destaque: sem ele a página funciona igual.
  const usage = useApi<Usage>('/stats/usage?days=7', { pollMs: USAGE_POLL_MS });

  const installed = useMemo<InstalledConnector[]>(() => {
    const bySlug = new Map(catalog.data?.flatMap((template) => [[template.id, template], [template.slug, template]] as const));
    const calls = new Map(usage.data?.byMcp?.map((row) => [row.mcp, row]));
    return (installations.data ?? [])
      .map((installation): InstalledConnector => {
        const origin = installation.template;
        const template = origin ? bySlug.get(origin.id) ?? bySlug.get(origin.slug) : undefined;
        const category = template?.category || origin?.category || NO_CATEGORY;
        const health = connectorHealth(installation, calls.get(installation.slug));
        return {
          kind: 'installed',
          key: installation.id,
          name: installation.name,
          category,
          installation,
          template,
          health,
          calls: calls.get(installation.slug)?.calls ?? 0,
          topTools: (usage.data?.topTools ?? []).filter((row) => row.mcp === installation.slug),
          searchable: searchText(installation.name, installation.slug, category, origin?.packageRef, installation.url, TRANSPORT_LABEL[installation.transport], INSTALLATION_STATUS_LABEL[health.status], template?.description, template && sourceOf(template)),
        };
      })
      .sort((a, b) => byUrgency(a.health, b.health) || b.calls - a.calls || a.name.localeCompare(b.name, 'pt-BR'));
  }, [installations.data, catalog.data, usage.data]);

  const available = useMemo<AvailableConnector[]>(() => {
    const used = new Set(installations.data?.flatMap(({ template }) => (template ? [template.id, template.slug] : [])));
    return (catalog.data ?? [])
      .filter((template) => !used.has(template.id) && !used.has(template.slug))
      .map((template): AvailableConnector => {
        const category = template.category || NO_CATEGORY;
        return {
          kind: 'available',
          key: template.id,
          name: template.name,
          category,
          template,
          searchable: searchText(template.name, template.slug, category, template.description, template.packageRef, template.url, TRANSPORT_LABEL[template.transport], sourceOf(template)),
        };
      })
      .sort((a, b) => Number(Boolean(b.template.official)) - Number(Boolean(a.template.official)) || b.template.installCount - a.template.installCount || a.name.localeCompare(b.name, 'pt-BR'));
  }, [installations.data, catalog.data]);

  return {
    installed,
    available,
    loading: !installations.data || !catalog.data || (!usage.data && !usage.error),
    error: installations.error ?? catalog.error,
    reload: () => Promise.all([installations.reload(), catalog.reload(), usage.reload()]).then(() => undefined),
  };
}

export const sourceOf = (template: Pick<Template, 'official' | 'visibility' | 'transport'>) =>
  template.official || template.transport === 'builtin' ? 'Oficial do Plugway' : template.visibility === 'private' ? 'Privado' : 'Comunidade';

export const itemsOf = ({ installed, available }: Pick<ReturnType<typeof useConnectors>, 'installed' | 'available'>, tab: ConnectorTab): ConnectorItem[] =>
  tab === 'installed' ? installed : tab === 'available' ? available : [...installed, ...available];

export const isUrgent = (item: InstalledConnector) => needsAttention(item.health);
