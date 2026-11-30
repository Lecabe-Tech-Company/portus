'use client';

import Link from 'next/link';
import { use, useMemo, useState } from 'react';
import { GitBranch, KeyRound, Pencil, Plus, Search, Webhook } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { RestServiceAuthDialog } from '@/components/rest-service-auth-dialog';
import { RestServiceDialog } from '@/components/rest-service-dialog';
import { HttpMethodBadge } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTableSection } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { relativeTime, useApi } from '@/lib/hooks';
import type { HttpMethod, RestEndpointSummary, RestServiceSummary } from '@/lib/types';
import { cn } from '@/lib/utils';

const METHODS: (HttpMethod | 'all')[] = ['all', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export default function ApiEndpointsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const isUnassigned = id === 'unassigned';

  const servicesApi = useApi<RestServiceSummary[]>('/rest-services');
  const endpointsApi = useApi<RestEndpointSummary[]>('/rest-endpoints');

  const [q, setQ] = useState('');
  const [method, setMethod] = useState<HttpMethod | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'enabled' | 'draft'>('all');
  const [authOpen, setAuthOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const service = useMemo(
    () => (isUnassigned ? null : (servicesApi.data ?? []).find((s) => s.id === id) ?? null),
    [isUnassigned, servicesApi.data, id],
  );

  const serviceEndpoints = useMemo(() => {
    const all = endpointsApi.data ?? [];
    return isUnassigned ? all.filter((e) => !e.serviceId) : all.filter((e) => e.serviceId === id);
  }, [endpointsApi.data, isUnassigned, id]);

  const methodCounts = useMemo(() => {
    const c: Partial<Record<HttpMethod, number>> = {};
    for (const ep of serviceEndpoints) c[ep.method] = (c[ep.method] ?? 0) + 1;
    return c;
  }, [serviceEndpoints]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return serviceEndpoints.filter((ep) => {
      if (method !== 'all' && ep.method !== method) return false;
      if (statusFilter === 'enabled' && !ep.enabled) return false;
      if (statusFilter === 'draft' && ep.enabled) return false;
      if (!term) return true;
      return `${ep.name} ${ep.slug} ${ep.url} ${ep.description}`.toLowerCase().includes(term);
    });
  }, [serviceEndpoints, method, statusFilter, q]);

  const loading = servicesApi.loading || endpointsApi.loading;
  const error = servicesApi.error ?? endpointsApi.error;

  if (error) {
    return (
      <ErrorState
        message={error}
        onRetry={() => {
          void servicesApi.reload();
          void endpointsApi.reload();
        }}
      />
    );
  }
  if (loading) return <Skeleton className="h-80 w-full" />;
  if (!isUnassigned && !service) {
    return <ErrorState message="API não encontrada." onRetry={() => void servicesApi.reload()} />;
  }

  const title = isUnassigned ? 'Endpoints sem API vinculada' : service!.name;
  const hasServiceAuth = Boolean(service?.auth && service.auth.type !== 'none');

  return (
    <>
      <PageHeader
        title={title}
        breadcrumbs={[
          { label: 'APIs', href: '/endpoints' },
          { label: title },
        ]}
        description={
          isUnassigned ? (
            'Endpoints criados fora de uma API agrupada.'
          ) : (
            <span className="flex flex-wrap items-center gap-2">
              {service!.baseUrl && <span className="code-block">{service!.baseUrl}</span>}
              {service!.description && <span>· {service!.description}</span>}
            </span>
          )
        }
      >
        {!isUnassigned && service && (
          <>
            <Button variant="outline" onClick={() => setAuthOpen(true)}>
              <KeyRound className="h-3.5 w-3.5" />
              {hasServiceAuth ? 'Autenticação ativa' : 'Autenticação'}
            </Button>
            <Button variant="outline" onClick={() => setEditOpen(true)}>
              <Pencil className="h-3.5 w-3.5" /> Editar API
            </Button>
          </>
        )}
        <Button asChild>
          <Link href={isUnassigned ? '/endpoints/new' : `/endpoints/new?serviceId=${id}`}>
            <Plus className="h-3.5 w-3.5" /> Configurar Novo Endpoint
          </Link>
        </Button>
      </PageHeader>

      {serviceEndpoints.length === 0 ? (
        <EmptyState
          icon={Webhook}
          title="Nenhum endpoint nesta API"
          description="Configure o primeiro endpoint manualmente ou importe uma especificação."
          action={
            <Button asChild>
              <Link href={isUnassigned ? '/endpoints/new' : `/endpoints/new?serviceId=${id}`}>
                <Plus /> Configurar Novo Endpoint
              </Link>
            </Button>
          }
        />
      ) : (
        <DataTableSection
          toolbar={
            <>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-72">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]"
                    aria-hidden="true"
                  />
                  <Input
                    type="search"
                    aria-label="Buscar endpoint"
                    placeholder="Buscar por nome, slug ou URL…"
                    className="pl-8"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                  />
                </div>
                <div role="radiogroup" aria-label="Filtrar por método HTTP" className="flex flex-wrap gap-1">
                  {METHODS.filter((m) => m === 'all' || methodCounts[m]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={method === m}
                      onClick={() => setMethod(m)}
                      className={cn(
                        'h-7.5 cursor-pointer rounded-md border px-2.5 text-[12px] font-medium transition-colors',
                        method === m
                          ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--on-accent)]'
                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)]',
                      )}
                    >
                      {m === 'all' ? 'Todos' : m}{' '}
                      <span className="tabular opacity-75">
                        {m === 'all' ? serviceEndpoints.length : methodCounts[m]}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <select
                aria-label="Filtrar por status"
                className="h-8 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12.5px] text-[var(--title)]"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              >
                <option value="all">Todos os status</option>
                <option value="enabled">Somente ativos</option>
                <option value="draft">Somente rascunhos</option>
              </select>
            </>
          }
          footer={
            <span>
              Exibindo <strong className="text-[var(--title)]">{filtered.length}</strong> de{' '}
              <strong className="text-[var(--title)]">{serviceEndpoints.length}</strong> endpoints
            </span>
          }
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Método</TableHead>
                <TableHead>Endpoint</TableHead>
                <TableHead>URL</TableHead>
                <TableHead>Fluxo / Parâmetros</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Atualizado</TableHead>
                <TableHead className="text-right">Ação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((ep) => {
                const preCount = (ep.preHooksCount ?? 0) + (hasServiceAuth && ep.useServiceAuth !== false ? 1 : 0);
                const postCount = ep.postHooksCount ?? 0;
                return (
                  <TableRow key={ep.id}>
                    <TableCell className="whitespace-nowrap">
                      <HttpMethodBadge method={ep.method} />
                    </TableCell>
                    <TableCell className="min-w-[200px]">
                      <Link
                        href={`/endpoints/${ep.id}`}
                        className="group block focus-visible:outline-none"
                      >
                        <span className="block font-semibold text-[var(--title)] group-hover:underline">
                          {ep.name}
                        </span>
                        <span className="code-block block truncate text-[11.5px] text-[var(--muted)]">
                          {ep.slug}
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell className="max-w-sm">
                      <span className="code-block block truncate text-[12px] text-[var(--muted)]" title={ep.url}>
                        {ep.url}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(preCount > 0 || postCount > 0) && (
                          <Badge variant="info" className="gap-1">
                            <GitBranch className="h-3 w-3" aria-hidden="true" />
                            {preCount > 0 ? `${preCount} pré` : ''}
                            {preCount > 0 && postCount > 0 ? ' · ' : ''}
                            {postCount > 0 ? `${postCount} pós` : ''}
                          </Badge>
                        )}
                        {ep.urlParamsCount > 0 && (
                          <Badge variant="outline">{ep.urlParamsCount} param{ep.urlParamsCount > 1 ? 's' : ''}</Badge>
                        )}
                        {ep.headerCount > 0 && (
                          <Badge variant="outline">{ep.headerCount} header{ep.headerCount > 1 ? 's' : ''}</Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {ep.enabled ? (
                        <Badge variant="positive">Ativo</Badge>
                      ) : (
                        <Badge variant="neutral">Rascunho</Badge>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right text-[12px] text-[var(--muted)]">
                      {relativeTime(ep.updatedAt)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/endpoints/${ep.id}`}>Verificar & Testar</Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}

              {filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-[13px] text-[var(--muted)]">
                    Nenhum endpoint com os filtros atuais.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </DataTableSection>
      )}

      {!isUnassigned && service && (
        <>
          <RestServiceAuthDialog
            open={authOpen}
            service={service}
            endpoints={serviceEndpoints}
            onOpenChange={setAuthOpen}
            onSaved={() => void servicesApi.reload()}
          />
          <RestServiceDialog
            open={editOpen}
            onOpenChange={setEditOpen}
            initial={service}
            onSaved={() => void servicesApi.reload()}
          />
        </>
      )}
    </>
  );
}
