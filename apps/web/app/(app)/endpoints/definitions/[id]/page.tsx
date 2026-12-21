'use client';

import Link from 'next/link';
import { use, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, Plus } from 'lucide-react';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Panel, PanelHead } from '@/components/panel';
import { HttpMethodBadge } from '@/components/status';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SkeletonRows } from '@/components/ui/skeleton';
import { api, errorMessage } from '@/lib/api';
import { slugify, useApi } from '@/lib/hooks';
import type { RestApiDefinitionDetail } from '@/lib/types';

function CreateInstance({ definition }: { definition: RestApiDefinitionDetail }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [baseUrl, setBaseUrl] = useState(definition.baseUrl ?? '');
  const [slugInput, setSlugInput] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const slug = slugInput ?? slugify(name).slice(0, 40);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const instance = await api.post<{ id: string }>(`/rest-api-definitions/${definition.id}/instances`, { name, slug, baseUrl });
      router.push(`/endpoints/services/${instance.id}/auth`);
    } catch (cause) {
      setError(errorMessage(cause));
      setSaving(false);
    }
  }

  return (
    <Dialog>
      <DialogTrigger asChild><Button><Plus /> Criar instância</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Criar instância de {definition.name}</DialogTitle>
          <DialogDescription>Identifique a conta ou loja. Você poderá configurar as credenciais e testar os endpoints em seguida.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <form onSubmit={submit} className="grid gap-4">
            <FormField id="rest-instance-name" label="Nome da instância" required>
              <Input required maxLength={80} placeholder="Ex.: Loja São Paulo" value={name} onChange={event => setName(event.target.value)} />
            </FormField>
            <FormField id="rest-instance-slug" label="Slug da instância" required>
              <Input required pattern="[a-z0-9-]{2,40}" value={slug} onChange={event => setSlugInput(event.target.value)} />
            </FormField>
            <FormField id="rest-instance-url" label="URL base da instância" required>
              <Input required type="url" value={baseUrl} onChange={event => setBaseUrl(event.target.value)} />
            </FormField>
            {error && <ErrorState message={error} />}
            <Button type="submit" loading={saving}>Criar e configurar autenticação</Button>
          </form>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

export default function ApiDefinitionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const result = useApi<RestApiDefinitionDetail>(`/rest-api-definitions/${id}`);
  const definition = result.data;
  if (result.error) return <ErrorState message={result.error} onRetry={result.reload} />;
  if (!definition) return <SkeletonRows count={4} rowHeight={64} />;

  return (
    <>
      <PageHeader title={definition.name} description={definition.description}
        breadcrumbs={[{ label: 'APIs', href: '/endpoints' }, { label: 'Configurações', href: '/endpoints/definitions' }, { label: definition.name }]}>
        <CreateInstance definition={definition} />
      </PageHeader>
      <div className="grid gap-4 lg:grid-cols-2 lg:items-start">
        <Panel>
          <PanelHead title={`Instâncias (${definition.instances.length})`} />
          {!definition.instances.length && <p className="px-4 pb-4 text-sm text-[var(--muted)]">Crie uma instância para conectar uma conta desta API.</p>}
          <ul className="divide-y divide-[var(--border)]">
            {definition.instances.map(instance => (
              <li key={instance.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <Link href={`/endpoints?api=${instance.id}`} className="font-medium hover:underline">{instance.name}</Link>
                  <p className="break-all text-xs text-[var(--muted)]">{instance.baseUrl}</p>
                </div>
                <Button variant="outline" size="sm" asChild><Link href={`/endpoints/services/${instance.id}/auth`}><KeyRound /> Autenticação</Link></Button>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel>
          <PanelHead title={`Endpoints do modelo (${definition.operations.length})`} />
          <ul className="divide-y divide-[var(--border)]">
            {definition.operations.map(operation => (
              <li key={operation.slug} className="flex items-start gap-3 px-4 py-3">
                <HttpMethodBadge method={operation.method} />
                <div className="min-w-0">
                  <p className="text-sm font-medium">{operation.name}</p>
                  <code className="break-all text-xs text-[var(--muted)]">{operation.path}</code>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
