'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Download,
  FolderPlus,
  KeyRound,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
  Webhook,
} from 'lucide-react';
import { toast } from 'react-toastify';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { RestServiceAuthDialog } from '@/components/rest-service-auth-dialog';
import { RestServiceDialog } from '@/components/rest-service-dialog';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DataTableSection, usePagination } from '@/components/ui/data-table';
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
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { api, errorMessage } from '@/lib/api';
import { relativeTime, useApi } from '@/lib/hooks';
import type { InstallationSummary, RestEndpointSummary, RestServiceSummary, Template } from '@/lib/types';

const SOURCE_FORMAT_LABELS: Record<string, string> = {
  openapi3: 'OpenAPI 3',
  swagger2: 'Swagger 2',
  scribe: 'Scribe',
  postman: 'Postman',
  docs: 'Docs',
  manual: 'Manual',
};

function authBadge(svc: RestServiceSummary) {
  const auth = svc.auth;
  if (!auth || auth.type === 'none') {
    return <Badge variant="neutral">Sem auth</Badge>;
  }
  if (auth.status === 'active') {
    return <Badge variant="positive">OAuth / Token ativo</Badge>;
  }
  if (auth.status === 'expired') {
    return <Badge variant="warning">Token expirado</Badge>;
  }
  if (auth.status === 'needs_auth') {
    return <Badge variant="golden">Autorizar OAuth</Badge>;
  }
  if (auth.status === 'error') {
    return <Badge variant="destructive">Erro na auth</Badge>;
  }
  return <Badge variant="info">Configurada</Badge>;
}

export default function ApisPage() {
  const servicesApi = useApi<RestServiceSummary[]>('/rest-services');
  const endpointsApi = useApi<RestEndpointSummary[]>('/rest-endpoints');
  const installs = useApi<InstallationSummary[]>('/installations');
  const catalog = useApi<Template[]>('/catalog');

  const [q, setQ] = useState('');
  const [serviceDialogOpen, setServiceDialogOpen] = useState(false);
  const [editingService, setEditingService] = useState<RestServiceSummary | null>(null);
  const [authServiceId, setAuthServiceId] = useState<string | null>(null);
  const [deletingService, setDeletingService] = useState<RestServiceSummary | null>(null);
  const [deleteWithEndpoints, setDeleteWithEndpoints] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const result = params.get('serviceAuth');
    if (!result) return;
    if (result === 'ok') {
      toast.success('Conta OAuth da API conectada com sucesso!');
      const sid = params.get('serviceId');
      if (sid) setAuthServiceId(sid);
    } else if (result === 'error') {
      const reason = params.get('reason') || 'Erro na autenticação OAuth.';
      toast.error(`Falha ao conectar OAuth da API: ${reason}`);
    }
    params.delete('serviceAuth');
    params.delete('serviceId');
    params.delete('reason');
    const nextSearch = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`);
  }, []);

  const services = servicesApi.data ?? [];
  const endpoints = endpointsApi.data ?? [];
  const loading = servicesApi.loading || endpointsApi.loading;
  const error = servicesApi.error ?? endpointsApi.error;

  const restInstall = useMemo(
    () => installs.data?.find((i) => i.transport === 'builtin' || i.template?.slug === 'plugway-rest') ?? null,
    [installs.data],
  );
  const restTemplate = useMemo(
    () => catalog.data?.find((t) => t.transport === 'builtin' || t.slug === 'plugway-rest') ?? null,
    [catalog.data],
  );

  const unassignedCount = useMemo(() => endpoints.filter((e) => !e.serviceId).length, [endpoints]);
  const unassignedActive = useMemo(() => endpoints.filter((e) => !e.serviceId && e.enabled).length, [endpoints]);

  const filteredServices = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return services;
    return services.filter((s) =>
      `${s.name} ${s.slug} ${s.baseUrl ?? ''} ${s.description}`.toLowerCase().includes(term),
    );
  }, [services, q]);

  const servicesPager = usePagination(filteredServices, {
    resetKey: q,
    itemLabel: 'APIs',
  });

  async function confirmDeleteService() {
    if (!deletingService) return;
    setDeleting(true);
    try {
      await api.del(
        `/rest-services/${deletingService.id}${deleteWithEndpoints ? '?deleteEndpoints=true' : ''}`,
      );
      toast.success(
        deleteWithEndpoints
          ? `API "${deletingService.name}" e seus endpoints removidos.`
          : `API "${deletingService.name}" removida (endpoints mantidos sem API).`,
      );
      setDeletingService(null);
      setDeleteWithEndpoints(false);
      await Promise.all([servicesApi.reload(), endpointsApi.reload()]);
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setDeleting(false);
  }

  return (
    <>
      <PageHeader
        title="APIs"
        description="Gerencie suas APIs configuradas, importe especificações OpenAPI/Docs e exponha endpoints para os agentes."
      >
        <Button variant="outline" asChild>
          <Link href="/endpoints/import">
            <Download className="h-3.5 w-3.5" /> Importar API
          </Link>
        </Button>
        <Button asChild>
          <Link href="/endpoints/new">
            <Plus className="h-3.5 w-3.5" /> Configurar Novo Endpoint
          </Link>
        </Button>
      </PageHeader>

      {!restInstall && restTemplate && !loading && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-warm)]/60 px-4 py-3 text-[13px]">
          <span className="text-[var(--title)]">
            Para que os agentes consigam chamar estes endpoints, ative o conector nativo <strong>Plugway REST</strong>.
          </span>
          <Button size="sm" variant="outline" asChild>
            <Link href={`/installations/new?template=${restTemplate.id}`}>
              Ativar conector <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      )}

      {error && (
        <ErrorState
          message={error}
          onRetry={() => {
            void servicesApi.reload();
            void endpointsApi.reload();
          }}
        />
      )}

      {loading && <Skeleton className="h-64 w-full" />}

      {!loading && !error && services.length === 0 && unassignedCount === 0 && (
        <EmptyState
          icon={Webhook}
          title="Nenhuma API configurada ainda"
          description="Importe uma documentação OpenAPI, Swagger, Scribe, Postman ou URL de docs, ou configure seu primeiro endpoint manualmente."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="outline" asChild>
                <Link href="/endpoints/import">
                  <Download /> Importar API
                </Link>
              </Button>
              <Button asChild>
                <Link href="/endpoints/new">
                  <Plus /> Configurar Novo Endpoint
                </Link>
              </Button>
            </div>
          }
        />
      )}

      {!loading && !error && (services.length > 0 || unassignedCount > 0) && (
        <DataTableSection
          pagination={servicesPager.pagination}
          toolbar={
            <>
              <div className="relative w-full sm:w-72">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  aria-label="Buscar API"
                  placeholder="Buscar API por nome, slug ou URL base…"
                  className="pl-8"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setEditingService(null);
                  setServiceDialogOpen(true);
                }}
              >
                <FolderPlus className="h-3.5 w-3.5" /> Nova API vazia
              </Button>
            </>
          }
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>API</TableHead>
                <TableHead>URL base</TableHead>
                <TableHead>Autenticação</TableHead>
                <TableHead className="text-right">Endpoints</TableHead>
                <TableHead>Origem</TableHead>
                <TableHead className="text-right">Atualizada</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {servicesPager.pageItems.map((svc) => (
                <TableRow key={svc.id}>
                  <TableCell className="min-w-[200px]">
                    <Link
                      href={`/endpoints/services/${svc.id}`}
                      className="group flex items-center gap-3 focus-visible:outline-none"
                    >
                      <span className="grid size-8 shrink-0 place-items-center rounded-[var(--radius-control)] bg-[var(--surface-warm)] text-[var(--title)]">
                        <Layers className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-[var(--title)] group-hover:underline">
                          {svc.name}
                        </span>
                        <span className="code-block block truncate text-[11.5px] text-[var(--muted)]">{svc.slug}</span>
                      </span>
                    </Link>
                  </TableCell>
                  <TableCell className="max-w-xs">
                    <span className="code-block block truncate text-[12px] text-[var(--muted)]">
                      {svc.baseUrl || '—'}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setAuthServiceId(svc.id)}
                      className="cursor-pointer rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                      title="Configurar autenticação OAuth / Token da API"
                    >
                      {authBadge(svc)}
                    </button>
                  </TableCell>
                  <TableCell className="tabular whitespace-nowrap text-right text-[13px]">
                    <Link
                      href={`/endpoints/services/${svc.id}`}
                      className="font-semibold text-[var(--title)] hover:underline"
                    >
                      {svc.endpointCount}
                    </Link>
                    {svc.activeEndpointCount !== svc.endpointCount && (
                      <span className="ml-1 text-[11.5px] text-[var(--muted)]">({svc.activeEndpointCount} ativos)</span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Badge variant="outline">
                      {SOURCE_FORMAT_LABELS[svc.sourceFormat ?? 'manual'] ?? svc.sourceFormat ?? 'Manual'}
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right text-[12px] text-[var(--muted)]">
                    {relativeTime(svc.updatedAt)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button asChild size="sm" variant="outline">
                        <Link href={`/endpoints/services/${svc.id}`}>Endpoints</Link>
                      </Button>
                      <IconButton
                        size="sm"
                        aria-label={`Autenticação de ${svc.name}`}
                        title="Autenticação OAuth / Token"
                        onClick={() => setAuthServiceId(svc.id)}
                      >
                        <KeyRound />
                      </IconButton>
                      <IconButton
                        size="sm"
                        aria-label={`Editar API ${svc.name}`}
                        onClick={() => {
                          setEditingService(svc);
                          setServiceDialogOpen(true);
                        }}
                      >
                        <Pencil />
                      </IconButton>
                      <IconButton
                        size="sm"
                        aria-label={`Excluir API ${svc.name}`}
                        className="hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                        onClick={() => {
                          setDeletingService(svc);
                          setDeleteWithEndpoints(false);
                        }}
                      >
                        <Trash2 />
                      </IconButton>
                    </div>
                  </TableCell>
                </TableRow>
              ))}

              {unassignedCount > 0 && !q.trim() && servicesPager.page === servicesPager.totalPages && (
                <TableRow>
                  <TableCell>
                    <Link
                      href="/endpoints/services/unassigned"
                      className="group flex items-center gap-3 focus-visible:outline-none"
                    >
                      <span className="grid size-8 shrink-0 place-items-center rounded-[var(--radius-control)] bg-[var(--surface-muted)] text-[var(--muted)]">
                        <Webhook className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span>
                        <span className="block font-medium text-[var(--title)] group-hover:underline">
                          Endpoints sem API vinculada
                        </span>
                        <span className="block text-[11.5px] text-[var(--muted)]">Endpoints criados avulsos</span>
                      </span>
                    </Link>
                  </TableCell>
                  <TableCell className="text-[var(--muted)]">—</TableCell>
                  <TableCell>
                    <Badge variant="neutral">Individual</Badge>
                  </TableCell>
                  <TableCell className="tabular text-right font-semibold text-[var(--title)]">
                    {unassignedCount}
                    {unassignedActive !== unassignedCount && (
                      <span className="ml-1 text-[11.5px] font-normal text-[var(--muted)]">
                        ({unassignedActive} ativos)
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge variant="outline">Manual</Badge>
                  </TableCell>
                  <TableCell className="text-right text-[var(--muted)]">—</TableCell>
                  <TableCell className="text-right">
                    <Button asChild size="sm" variant="outline">
                      <Link href="/endpoints/services/unassigned">Endpoints</Link>
                    </Button>
                  </TableCell>
                </TableRow>
              )}

              {filteredServices.length === 0 && q.trim() && (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-[13px] text-[var(--muted)]">
                    Nenhuma API encontrada com &ldquo;{q}&rdquo;.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </DataTableSection>
      )}

      <RestServiceDialog
        open={serviceDialogOpen}
        onOpenChange={setServiceDialogOpen}
        initial={editingService}
        onSaved={() => {
          void servicesApi.reload();
        }}
      />

      {authServiceId && (
        <RestServiceAuthDialog
          open
          service={services.find((s) => s.id === authServiceId) ?? null}
          endpoints={endpoints.filter((e) => e.serviceId === authServiceId)}
          onOpenChange={(open) => !open && setAuthServiceId(null)}
          onSaved={() => {
            void servicesApi.reload();
          }}
        />
      )}

      <Dialog open={Boolean(deletingService)} onOpenChange={(o) => !o && !deleting && setDeletingService(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <DialogTitle>Excluir API {deletingService?.name}?</DialogTitle>
            <DialogDescription>
              Escolha se deseja manter os endpoints desta API como avulsos ou excluí-los permanentemente junto com a API.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <label className="flex cursor-pointer items-start gap-2.5 text-[13px] text-[var(--title)]">
              <Checkbox checked={deleteWithEndpoints} onCheckedChange={(v) => setDeleteWithEndpoints(Boolean(v))} />
              <span>
                Excluir também os <strong>{deletingService?.endpointCount ?? 0}</strong> endpoints desta API
              </span>
            </label>
          </DialogBody>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeletingService(null)} disabled={deleting}>
              Cancelar
            </Button>
            <Button variant="destructive" loading={deleting} onClick={confirmDeleteService}>
              Excluir API
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
