'use client';

import { useMemo } from 'react';
import { useApi } from '@/lib/hooks';
import type { InstallationSummary, RestApiDefinitionSummary, RestEndpointSummary, RestServiceSummary, Template } from '@/lib/types';
import { groupApis } from './model';

const LOGGED_CALL = 'call_api_endpoint:';

export interface EndpointUsage {
  calls: number;
  errors: number;
  avgMs: number;
}

/** Só o que esta área usa de GET /stats/tokens. */
interface ToolStats {
  byTool?: (EndpointUsage & { tool: string })[];
}

/** Conector nativo que expõe os endpoints aos agentes. Sem ele, ninguém chama uma API pelo Plugway. */
export function useRestConnector() {
  const installations = useApi<InstallationSummary[]>('/installations');
  const connector = installations.data?.find((item) => item.transport === 'builtin') ?? null;
  const missing = Boolean(installations.data) && !connector;
  const catalog = useApi<Template[]>(missing ? '/catalog' : null);
  const template = missing ? catalog.data?.find((item) => item.transport === 'builtin') ?? null : null;
  return { connector, missing, activateHref: template ? `/installations/new?template=${template.id}` : null };
}

/**
 * Chamadas de 7 dias por slug de endpoint. O registro grava "call_api_endpoint:slug", e o servidor
 * devolve as 200 ferramentas com mais tokens: acima disso, o resto aparece sem uso.
 */
function useEndpointUsage(connectorSlug: string | undefined) {
  const stats = useApi<ToolStats>(connectorSlug ? `/stats/tokens?days=7&mcp=${encodeURIComponent(connectorSlug)}` : null);
  return useMemo(() => new Map((stats.data?.byTool ?? [])
    .filter((item) => item.tool.startsWith(LOGGED_CALL))
    .map((item) => [item.tool.slice(LOGGED_CALL.length), item])), [stats.data]);
}

/** APIs da empresa com instâncias, endpoints e uso. */
export function useRestApis() {
  const definitions = useApi<RestApiDefinitionSummary[]>('/rest-api-definitions');
  const services = useApi<RestServiceSummary[]>('/rest-services');
  const endpoints = useApi<RestEndpointSummary[]>('/rest-endpoints');
  const rest = useRestConnector();
  const usage = useEndpointUsage(rest.connector?.slug);

  const groups = useMemo(
    () => (definitions.data && services.data && endpoints.data ? groupApis(definitions.data, services.data, endpoints.data) : undefined),
    [definitions.data, services.data, endpoints.data],
  );
  const reload = async () => { await Promise.all([definitions.reload(), services.reload(), endpoints.reload()]); };

  return { groups, usage, rest, reload, setEndpoints: endpoints.setData, error: definitions.error ?? services.error ?? endpoints.error };
}

export type RestApis = ReturnType<typeof useRestApis>;
export type UsageMap = RestApis['usage'];
