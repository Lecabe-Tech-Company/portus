'use client';

import { useCallback, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { ApiError, api, errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import type { Grant } from '@/lib/types';
import { canUseTool, grantConnector, replaceConnector, toggleTool, type ScopeItem } from './tool-access';

const isActive = (grant: Grant, now: number) => !grant.revokedAt && (!grant.expiresAt || Date.parse(grant.expiresAt) > now);
const lastUse = (grant: Grant) => (grant.lastUsedAt ? Date.parse(grant.lastUsedAt) : 0);

/**
 * Conexões ativas e a troca do que cada uma pode usar neste conector.
 * No conector nativo entram só as que já têm acesso: incluir uma nova por aqui liberaria todos os endpoints dela.
 */
export function useConnectorAccess(installationId: string, toolNames: ReadonlySet<string>, builtin: boolean) {
  const { data, error, loading, reload, setData } = useApi<Grant[]>('/grants');
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set());

  const grants = useMemo(() => {
    const now = Date.now();
    return (data ?? [])
      .filter((grant) => isActive(grant, now) && (!builtin || grantConnector(grant, installationId)))
      .sort((a, b) => lastUse(b) - lastUse(a));
  }, [data, builtin, installationId]);

  const change = useCallback(async (grantId: string, next: (grant: Grant) => ScopeItem | null) => {
    setSaving((current) => new Set(current).add(grantId));
    try {
      // Relê antes de gravar: a API troca o escopo inteiro, e outra aba pode ter mudado os outros conectores.
      const fresh = (await api.get<Grant[]>('/grants')).find((grant) => grant.id === grantId);
      if (!fresh) throw new ApiError(404, 'Esta conexão não existe mais.');
      const updated = await api.patch<Grant>(`/grants/${grantId}`, { installations: replaceConnector(fresh, installationId, next(fresh)) });
      setData((current) => current?.map((grant) => (grant.id === grantId ? { ...grant, ...updated } : grant)));
    } catch (err) {
      toast.error(errorMessage(err));
      await reload();
    }
    setSaving((current) => {
      const rest = new Set(current);
      rest.delete(grantId);
      return rest;
    });
  }, [installationId, reload, setData]);

  return {
    grants,
    loading,
    error,
    reload,
    canUse: (grant: Grant, tool: string) => canUseTool(grant, installationId, tool),
    isSaving: (grantId: string) => saving.has(grantId),
    setTool: (grantId: string, tool: string, on: boolean) => change(grantId, (grant) => toggleTool(grant, installationId, tool, on, toolNames)),
    setAll: (grantId: string, on: boolean) =>
      change(grantId, () => (on ? { installationId, allowedTools: null, allowedEndpoints: null } : null)),
  };
}

export type ConnectorAccess = ReturnType<typeof useConnectorAccess>;
