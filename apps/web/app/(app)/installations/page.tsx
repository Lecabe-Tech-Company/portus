'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { toast } from 'react-toastify';
import { Globe, Package, Plug } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Panel } from '@/components/panel';
import { InstallationStatusBadge, TRANSPORT_LABEL } from '@/components/status';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { relativeTime, useApi } from '@/lib/hooks';
import type { InstallationSummary } from '@/lib/types';

export default function InstallationsPage() {
  const { data, error, loading, reload } = useApi<InstallationSummary[]>('/installations', { pollMs: 15000 });

  // Retorno do callback OAuth com erro (o provedor recusou ou o state expirou).
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get('oauth') === 'error') {
      toast.error(`Não foi possível conectar: ${p.get('reason') ?? 'erro desconhecido'}`);
      window.history.replaceState(null, '', '/installations');
    }
  }, []);

  return (
    <>
      <PageHeader
        title="Meus MCPs"
        description="Cada MCP instalado aparece para o agente pelo seu slug, dentro de list_mcp_tools."
        action={{ label: 'Instalar MCP', href: '/installations/new' }}
      />
      {error && <ErrorState message={error} onRetry={reload} />}
      {loading && <Skeleton className="h-56 w-full" />}
      {data && !data.length && (
        <Panel>
          <EmptyState
            icon={Plug}
            title="Nenhum MCP ainda"
            description="Instale do catálogo ou conecte um MCP remoto por URL."
            action={
              <Button asChild>
                <Link href="/installations/new">Instalar o primeiro</Link>
              </Button>
            }
          />
        </Panel>
      )}
      {data && data.length > 0 && (
        <Panel>
          <ul className="divide-y divide-[var(--border)]">
            {data.map((i) => {
              const Icon = i.transport === 'stdio' ? Package : Globe;
              return (
                <li key={i.id}>
                  <Link
                    href={`/installations/${i.id}`}
                    className="flex items-center gap-4 px-5 py-3.5 transition-colors hover:bg-[var(--surface-muted)] focus-visible:bg-[var(--surface-muted)] focus-visible:outline-none"
                  >
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[var(--border)] bg-white">
                      <Icon className="h-4 w-4 text-[var(--title)]" aria-hidden="true" strokeWidth={1.75} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[14px] font-medium text-[var(--title)]">{i.name}</span>
                        <span className="code-block text-[11.5px] text-[var(--muted)]">{i.slug}</span>
                      </span>
                      <span className="mt-0.5 block truncate text-[12.5px] text-[var(--muted)]">
                        {i.lastError && i.status !== 'ok' ? (
                          <span className="text-[var(--danger)]">{i.lastError}</span>
                        ) : (
                          <>
                            {TRANSPORT_LABEL[i.transport]} · {i.template?.packageRef ?? i.url}
                          </>
                        )}
                      </span>
                    </span>
                    <span className="hidden shrink-0 text-right text-[12px] text-[var(--muted)] sm:block">
                      <span className="tabular block font-medium text-[var(--title)]">{i.toolCount} tools</span>
                      atualizado {relativeTime(i.toolsRefreshedAt)}
                    </span>
                    <InstallationStatusBadge status={i.status} />
                  </Link>
                </li>
              );
            })}
          </ul>
        </Panel>
      )}
    </>
  );
}
