'use client';

import Link from 'next/link';
import { use, useEffect, useState, type FormEvent } from 'react';
import { Layers, Plus, Trash2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Panel, PanelHead } from '@/components/panel';
import { RestServiceAuthForm } from '@/components/rest-service-auth-form';
import { Button, IconButton } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import { api, errorMessage, oauthReason } from '@/lib/api';
import type { RestEndpointSummary, RestServiceSummary } from '@/lib/types';

function InstanceHeaders({ service, onSaved }: { service: RestServiceSummary; onSaved: () => void }) {
  const [fields, setFields] = useState(() => {
    const rows = new Map((service.headerFields ?? []).map(({ name, prefix }) => [
      name.toLowerCase(), { name, prefix, value: '', valueSet: false },
    ]));
    for (const { name, valueSet } of service.instanceHeaders ?? []) {
      const key = name.toLowerCase();
      rows.set(key, { name, prefix: rows.get(key)?.prefix, value: '', valueSet });
    }
    return [...rows.values()];
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const updated = await api.patch<RestServiceSummary>(`/rest-services/${service.id}/headers`,
        fields.filter(field => field.name.trim()).map(({ name, value }) => ({ name: name.trim(), value })));
      const configured = new Set(updated.instanceHeaders?.map(field => field.name.toLowerCase()));
      setFields(current => current.map(field => ({ ...field, value: '', valueSet: configured.has(field.name.toLowerCase()) })));
      onSaved();
      toast.success('Cabeçalhos salvos nesta instância.');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Panel className="mb-5 max-w-4xl">
      <PanelHead title="Cabeçalhos da instância" description="Salve chaves e tokens usados por todos os endpoints desta conta.">
        <Button size="sm" type="button" variant="outline" onClick={() => setFields(rows => [...rows, { name: '', value: '', prefix: undefined, valueSet: false }])}>
          <Plus /> Cabeçalho
        </Button>
      </PanelHead>
      <form onSubmit={save} className="grid gap-3 p-4">
        {fields.map((field, index) => (
          <div key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2">
            <Input aria-label={`Nome do cabeçalho ${index + 1}`} placeholder="Authorization" value={field.name} maxLength={100}
              onChange={event => setFields(rows => rows.map((row, i) => i === index ? { ...row, name: event.target.value } : row))} />
            <Input aria-label={`Valor de ${field.name || 'cabeçalho'}`} type="password" autoComplete="new-password" maxLength={8192}
              placeholder={field.valueSet ? 'Valor protegido' : `${field.prefix ?? ''}Valor`} value={field.value}
              onChange={event => setFields(rows => rows.map((row, i) => i === index ? { ...row, value: event.target.value } : row))} />
            <IconButton type="button" aria-label={`Remover ${field.name || 'cabeçalho'}`} onClick={() => setFields(rows => rows.filter((_, i) => i !== index))}>
              <Trash2 />
            </IconButton>
          </div>
        ))}
        {error && <ErrorState message={error} />}
        <Button className="justify-self-start" type="submit" loading={saving}>Salvar cabeçalhos</Button>
      </form>
    </Panel>
  );
}

export default function ApiServiceAuthPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);

  const serviceApi = useApi<RestServiceSummary>(`/rest-services/${id}`);
  const endpointsApi = useApi<RestEndpointSummary[]>('/rest-endpoints');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const qs = new URLSearchParams(window.location.search);
    const result = qs.get('serviceAuth');
    if (!result) return;
    if (result === 'ok') {
      toast.success('Conta OAuth da API conectada com sucesso!');
    } else if (result === 'error') {
      const reason = oauthReason(qs.get('reason'));
      toast.error(`Falha ao conectar OAuth da API: ${reason}`, { autoClose: 12000 });
    }
    qs.delete('serviceAuth');
    qs.delete('reason');
    const nextSearch = qs.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`);
  }, []);

  const loading = serviceApi.loading || endpointsApi.loading;
  const error = serviceApi.error ?? endpointsApi.error;

  if (error) {
    return (
      <ErrorState
        message={error}
        onRetry={() => {
          void serviceApi.reload();
          void endpointsApi.reload();
        }}
      />
    );
  }

  if (loading || !serviceApi.data) {
    return (
      <div className="grid max-w-4xl gap-5">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const service = serviceApi.data;
  const endpoints = endpointsApi.data ?? [];

  return (
    <>
      <PageHeader
        title={service.definitionId ? 'Autenticação da instância' : 'Autenticação da API'}
        breadcrumbs={[
          { label: 'APIs', href: '/endpoints' },
          { label: service.name, href: `/endpoints?api=${service.id}` },
          { label: 'Autenticação' },
        ]}
        description="Configure um Bearer Token fixo, OAuth 2.0 ou um endpoint de geração de token uma única vez. Todos os endpoints que herdam a autenticação da API compartilham esse token."
      >
        <Button variant="outline" asChild>
          <Link href={`/endpoints?api=${service.id}`}>
            <Layers className="h-3.5 w-3.5" /> Ver endpoints ({service.endpointCount})
          </Link>
        </Button>
      </PageHeader>

      {service.definitionId && <InstanceHeaders key={service.id} service={service} onSaved={() => void serviceApi.reload()} />}
      <RestServiceAuthForm
        service={service}
        endpoints={service.definitionId ? endpoints.filter(endpoint => endpoint.serviceId === service.id) : endpoints}
        backHref={`/endpoints?api=${service.id}`}
        onSaved={() => {
          void serviceApi.reload();
        }}
      />
    </>
  );
}
