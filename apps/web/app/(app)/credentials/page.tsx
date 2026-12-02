'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { KeyRound, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { DataTableSection, usePagination } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { KpiStrip } from '@/components/ui/kpi-strip';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, errorMessage } from '@/lib/api';
import { formatDate, relativeTime, useApi } from '@/lib/hooks';
import type { Grant } from '@/lib/types';
import { cn } from '@/lib/utils';

const nf = new Intl.NumberFormat('pt-BR');

function isExpired(g: Grant) {
  return Boolean(g.expiresAt && new Date(g.expiresAt).getTime() < Date.now());
}

function isHealthy(g: Grant) {
  return !g.revokedAt && !isExpired(g) && (g.installations.length > 0 || (g.skillIds?.length ?? 0) > 0 || !!g.allowAdminTools);
}

export default function CredentialsPage() {
  const grants = useApi<Grant[]>('/grants');
  const [q, setQ] = useState('');
  const [showRevoked, setShowRevoked] = useState(false);

  async function revoke(g: Grant) {
    const ok = await confirmAction({
      title: `Revogar ${g.name}?`,
      description: 'O Plugway passa a recusar esta credencial. Arquivos de skills já baixados permanecem nos projetos. A revogação é definitiva.',
      destructive: true,
      confirmLabel: 'Revogar',
    });
    if (!ok) return;
    try {
      await api.del(`/grants/${g.id}`);
      toast.success('Credencial revogada.');
      await grants.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const all = grants.data ?? [];
  const active = useMemo(() => all.filter((g) => !g.revokedAt), [all]);
  const healthyCount = useMemo(() => all.filter(isHealthy).length, [all]);
  const revokedCount = all.length - active.length;

  const topGrant = useMemo(() => {
    const sorted = [...active].sort((a, b) => (b.calls30d ?? 0) - (a.calls30d ?? 0));
    const best = sorted[0];
    return best && (best.calls30d ?? 0) > 0 ? best : null;
  }, [active]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return all.filter((g) => {
      if (!showRevoked && g.revokedAt) return false;
      if (!term) return true;
      return `${g.name} ${g.tokenPrefix} ${g.clientName ?? ''} ${g.installations.map((i) => i.slug).join(' ')}`
        .toLowerCase()
        .includes(term);
    });
  }, [all, showRevoked, q]);

  const rowsPager = usePagination(rows, {
    resetKey: `${q}|${showRevoked}`,
    itemLabel: 'credenciais',
  });

  return (
    <>
      <PageHeader
        title="Credenciais"
        description="Gerencie tokens e conexões OAuth com controle granular de conectores, ferramentas e endpoints."
      >
        <Button asChild>
          <Link href="/credentials/new">
            <Plus className="h-3.5 w-3.5" /> Nova credencial
          </Link>
        </Button>
      </PageHeader>

      {grants.error && <ErrorState message={grants.error} onRetry={grants.reload} />}
      {grants.loading && (
        <div className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      )}

      {grants.data && (
        <div className="space-y-6">
          <KpiStrip
            items={[
              {
                label: 'Total de credenciais',
                value: nf.format(all.length),
                hint: `${active.length} ativas · ${revokedCount} revogadas`,
              },
              {
                label: 'Saudáveis',
                value: nf.format(healthyCount),
                hint: 'Ativas, dentro da validade e com conectores',
                tone: 'positive',
              },
              {
                label: 'Mais usada no hub (30d)',
                value: topGrant ? topGrant.name : '—',
                hint: topGrant
                  ? `${nf.format(topGrant.calls30d ?? 0)} chamadas nos últimos 30 dias`
                  : 'Nenhuma chamada nos últimos 30 dias',
              },
            ]}
          />

          {all.length === 0 ? (
            <EmptyState
              icon={KeyRound}
              title="Nenhuma credencial cadastrada"
              description="Crie sua primeira credencial para liberar conectores, APIs e skills para um agente."
              action={
                <Button asChild>
                  <Link href="/credentials/new">
                    <Plus /> Nova credencial
                  </Link>
                </Button>
              }
            />
          ) : (
            <DataTableSection
              pagination={rowsPager.pagination}
              toolbar={
                <>
                  <div className="relative w-full sm:w-72">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]"
                      aria-hidden="true"
                    />
                    <Input
                      type="search"
                      aria-label="Buscar credencial"
                      placeholder="Buscar por nome, prefixo ou conector…"
                      className="pl-8"
                      value={q}
                      onChange={(e) => setQ(e.target.value)}
                    />
                  </div>
                  <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-[var(--text)]">
                    <Checkbox checked={showRevoked} onCheckedChange={(v) => setShowRevoked(Boolean(v))} />
                    Mostrar revogadas ({revokedCount})
                  </label>
                </>
              }
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Credencial</TableHead>
                    <TableHead>Acesso liberado</TableHead>
                    <TableHead>Prefixo</TableHead>
                    <TableHead>Expiração</TableHead>
                    <TableHead className="text-right">Chamadas (30d)</TableHead>
                    <TableHead className="text-right">Último uso</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Ações</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rowsPager.pageItems.map((g) => {
                    const expired = isExpired(g);
                    const revoked = Boolean(g.revokedAt);
                    return (
                      <TableRow key={g.id} className={cn(revoked && 'opacity-60')}>
                        <TableCell className="min-w-[190px]">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={cn('font-semibold text-[var(--title)]', revoked && 'line-through')}>
                              {g.name}
                            </span>
                            <Badge variant={g.type === 'oauth' ? 'info' : 'outline'}>
                              {g.type === 'oauth' ? `OAuth${g.clientName ? ` · ${g.clientName}` : ''}` : 'Token'}
                            </Badge>
                            {g.allowAdminTools && <Badge variant="golden">Admin MCP</Badge>}
                          </div>
                        </TableCell>
                        <TableCell className="max-w-md">
                          {Boolean(g.skillIds?.length) && <Badge variant="outline">{g.skillIds.length} skills</Badge>}
                          {g.installations.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {g.installations.map((i) => {
                                const parts: string[] = [];
                                if (i.allowedTools != null) {
                                  parts.push(`${i.allowedTools.length}/${i.toolCount ?? i.allowedTools.length} ferr.`);
                                }
                                if (i.allowedEndpoints != null) {
                                  parts.push(
                                    `${i.allowedEndpoints.length}/${i.endpointCount ?? i.allowedEndpoints.length} endp.`,
                                  );
                                }
                                return (
                                  <span
                                    key={i.id}
                                    className="code-block inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--surface-muted)]/60 px-1.5 py-0.5 text-[11px] text-[var(--title)]"
                                  >
                                    {i.slug}
                                    {parts.length > 0 && (
                                      <span className="font-sans text-[10.5px] text-[var(--accent)]">
                                        ({parts.join(' · ')})
                                      </span>
                                    )}
                                  </span>
                                );
                              })}
                            </div>
                          ) : g.allowAdminTools ? (
                            <span className="text-[12px] text-[var(--muted)]">Somente administração Plugway</span>
                          ) : !g.skillIds?.length && (
                            <span className="text-[12px] text-[var(--warning)]">Nenhum recurso</span>
                          )}
                        </TableCell>
                        <TableCell className="code-block whitespace-nowrap text-[12px] text-[var(--muted)]">
                          {g.tokenPrefix}…
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-[12.5px] text-[var(--muted)]">
                          {g.expiresAt ? formatDate(g.expiresAt, false) : 'Nunca'}
                        </TableCell>
                        <TableCell className="tabular whitespace-nowrap text-right font-medium text-[var(--title)]">
                          {nf.format(g.calls30d ?? 0)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right text-[12px] text-[var(--muted)]">
                          {relativeTime(g.lastUsedAt)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          {revoked ? (
                            <Badge variant="neutral">Revogada</Badge>
                          ) : expired ? (
                            <Badge variant="destructive">Expirada</Badge>
                          ) : g.installations.length === 0 && !g.skillIds?.length && !g.allowAdminTools ? (
                            <Badge variant="warning">Sem acesso</Badge>
                          ) : (
                            <Badge variant="positive">Saudável</Badge>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right">
                          {!revoked && (
                            <div className="inline-flex items-center gap-1">
                              <IconButton size="sm" aria-label={`Editar ${g.name}`} asChild>
                                <Link href={`/credentials/${g.id}`}>
                                  <Pencil />
                                </Link>
                              </IconButton>
                              <IconButton
                                size="sm"
                                aria-label={`Revogar ${g.name}`}
                                className="hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                                onClick={() => revoke(g)}
                              >
                                <Trash2 />
                              </IconButton>
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {rows.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={8} className="py-8 text-center text-[13px] text-[var(--muted)]">
                        <p>Nenhuma credencial com esses filtros.</p>
                        <Button variant="link" className="mt-2" onClick={() => { setQ(''); setShowRevoked(true); }}>Mostrar todas as credenciais</Button>
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </DataTableSection>
          )}
        </div>
      )}
    </>
  );
}
