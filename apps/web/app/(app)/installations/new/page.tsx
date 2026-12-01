'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { toast } from 'react-toastify';
import { ConfigFields } from '@/components/config-fields';
import { ConnectorLogo, ConnectorLogoField } from '@/components/connector-logo';
import { ErrorState } from '@/components/empty-state';
import { OAuthClientFields, oauthPayload, validateRequiredOAuthClient, type OAuthClientValue } from '@/components/oauth-client-fields';
import { PageHeader } from '@/components/page-header';
import { HttpMethodBadge, TRANSPORT_LABEL } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { slugify, useApi } from '@/lib/hooks';
import type { OAuthRegistrationInfo, RestEndpointSummary, Template } from '@/lib/types';

const EMPTY_OAUTH: OAuthClientValue = { clientId: '', clientSecret: '', scopes: '' };

function ConfigureCatalogConnector() {
  const router = useRouter();
  const params = useSearchParams();
  const templateId = params.get('template');
  const sourceParam = params.get('source');

  const catalog = useApi<Template[]>('/catalog');
  const endpoints = useApi<RestEndpointSummary[]>('/rest-endpoints');

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [oauth, setOauth] = useState<OAuthClientValue>(EMPTY_OAUTH);
  const [restrictEndpoints, setRestrictEndpoints] = useState(false);
  const [endpointIds, setEndpointIds] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Links legados ?source=remote redirecionam para a página dedicada de Conector Personalizado.
  useEffect(() => {
    if (sourceParam === 'remote') {
      router.replace('/installations/remote');
    } else if (!templateId) {
      router.replace('/installations');
    }
  }, [sourceParam, templateId, router]);

  const template = catalog.data?.find((t) => t.id === templateId) ?? null;
  const isBuiltin = template?.transport === 'builtin';
  const [registration, setRegistration] = useState<OAuthRegistrationInfo | null>(null);
  const probeTemplateId = template?.upstreamAuth === 'oauth' && !template.hasStaticOAuthClient ? template.id : null;

  // Descobre antes de instalar se o provedor aceita registro automático ou exige Client ID / Secret.
  useEffect(() => {
    if (!probeTemplateId) return;
    let alive = true;
    api
      .post<OAuthRegistrationInfo>('/installations/oauth/probe', { templateId: probeTemplateId })
      .then((r) => alive && setRegistration(r))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [probeTemplateId]);
  const needsClient = Boolean(registration?.needsClient);

  useEffect(() => {
    if (template && !name) {
      setName(template.name);
      if (!slugTouched) setSlug(template.slug);
    }
  }, [template, name, slugTouched]);

  function onName(v: string) {
    setName(v);
    if (!slugTouched) setSlug(slugify(v));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!template) return;
    const localErrors = validateRequiredOAuthClient(oauth, { required: needsClient, guide: registration?.guide });
    if (Object.keys(localErrors).length) {
      setErrors(localErrors);
      setError('Informe os dados do seu app OAuth para continuar.');
      return;
    }
    setSaving(true);
    setErrors({});
    setError(null);
    try {
      const created = await api.post<{ id: string }>('/installations', {
        source: 'template',
        templateId: template.id,
        slug,
        name,
        ...(logoUrl ? { logoUrl } : {}),
        ...(isBuiltin ? { endpointIds: restrictEndpoints ? endpointIds : [] } : { values }),
        ...(template.upstreamAuth === 'oauth' ? oauthPayload(oauth) : {}),
      });
      toast.success('Conector instalado com sucesso.');
      router.push(`/installations/${created.id}`);
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err));
    }
    setSaving(false);
  }

  if (!templateId || sourceParam === 'remote') return <Skeleton className="h-72 w-full" />;
  if (catalog.error) return <ErrorState message={catalog.error} onRetry={catalog.reload} />;
  if (catalog.loading) return <Skeleton className="h-72 w-full" />;
  if (!template) {
    return (
      <ErrorState
        message="Conector não encontrado no catálogo."
        onRetry={() => router.push('/installations')}
      />
    );
  }

  return (
    <>
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            <ConnectorLogo logoUrl={logoUrl ?? template.logoUrl} name={template.name} transport={template.transport} size="md" />
            <span className="min-w-0 break-words">{template.name}</span>
          </span>
        }
        breadcrumbs={[
          { label: 'Conectores', href: '/installations' },
          { label: 'Instalar conector' },
        ]}
        description={template.description}
      />
      <div className="mb-6 flex max-w-3xl flex-wrap items-center gap-2">
        <Badge variant="outline">{TRANSPORT_LABEL[template.transport]}</Badge>
        {template.upstreamAuth === 'oauth' && <Badge variant="golden">OAuth</Badge>}
        <span className="code-block min-w-0 break-all text-xs text-[var(--muted)]">
          {isBuiltin ? 'APIs REST do Plugway' : (template.packageRef ?? template.url)}
        </span>
      </div>

      <form onSubmit={submit} className="grid max-w-3xl gap-6" noValidate>
        {error && (
          <div
            role="alert"
            className="rounded-[var(--radius-control)] border border-[var(--danger-border)] bg-[var(--danger-soft)] px-4 py-3 text-[13px] text-[var(--danger)]"
          >
            {error}
          </div>
        )}

        <section className="grid gap-4 sm:grid-cols-2">
          <FormField id="inst-name" label="Nome desta instalação" required error={errors.name}>
            <Input value={name} onChange={(e) => onName(e.target.value)} />
          </FormField>
          <FormField
            id="inst-slug"
            label="Identificador do agente (slug)"
            required
            hint="Identificador usado pelos agentes para chamar este conector."
            error={errors.slug}
          >
            <Input
              className="code-block"
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value.toLowerCase());
              }}
            />
          </FormField>
        </section>

        {!isBuiltin && template.configSchema.length > 0 && (
          <section className="border-t border-[var(--border)] pt-5">
            <h2 className="mb-3 text-base leading-6 font-semibold text-[var(--title)]">Variáveis de configuração</h2>
            <ConfigFields schema={template.configSchema} values={values} onChange={setValues} errors={errors} />
          </section>
        )}

        {template.upstreamAuth === 'oauth' && (
          <section className="border-t border-[var(--border)] pt-5">
            <div className="mb-3 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
              <h2 className="text-base leading-6 font-semibold text-[var(--title)]">Autenticação OAuth</h2>
            </div>
            <p className="mb-4 text-sm leading-5 text-[var(--muted)]">
              {needsClient
                ? 'Este provedor exige um app OAuth seu. Preencha os dados abaixo; depois de instalar, é só autorizar sua conta.'
                : 'Depois de instalar, você autoriza sua conta neste provedor. Campos abaixo são opcionais.'}
            </p>
            <OAuthClientFields
              value={oauth}
              onChange={setOauth}
              errors={errors}
              callbackUrl={registration?.callbackUrl}
              defaultScopes={template.oauthScopes}
              templateClient={template.hasStaticOAuthClient}
              required={needsClient}
              guide={registration?.guide}
            />
          </section>
        )}

        {isBuiltin && (
          <section className="grid gap-3 border-t border-[var(--border)] pt-5">
            <h2 className="text-base leading-6 font-semibold text-[var(--title)]">Endpoints disponíveis</h2>
            <label className="flex cursor-pointer items-center gap-2.5 text-[13px] font-medium text-[var(--title)]">
              <Checkbox checked={!restrictEndpoints} onCheckedChange={(v) => setRestrictEndpoints(!v)} />
              Liberar todos os endpoints ativos ({endpoints.data?.filter((e) => e.enabled).length ?? 0} ativos)
            </label>
            {restrictEndpoints && (
              endpoints.data && endpoints.data.length > 0 ? (
                <ul className="divide-y divide-[var(--border)] border-y border-[var(--border)]">
                  {endpoints.data.map((ep) => (
                    <li key={ep.id}>
                      <label className="flex cursor-pointer items-center gap-3 px-2 py-2 hover:bg-[var(--surface-muted)]">
                        <Checkbox
                          checked={endpointIds.includes(ep.id)}
                          onCheckedChange={(v) =>
                            setEndpointIds((prev) => (v ? [...prev, ep.id] : prev.filter((id) => id !== ep.id)))
                          }
                        />
                        <HttpMethodBadge method={ep.method} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-[var(--title)]">{ep.name}</span>
                          <span className="code-block block truncate text-[11.5px] text-[var(--muted)]">
                            {ep.slug} · {ep.url}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm leading-5 text-[var(--muted)]">
                  Nenhum endpoint cadastrado ainda.{' '}
                  <Link href="/endpoints" className="text-[var(--accent)] underline">
                    Ir para APIs
                  </Link>
                </p>
              )
            )}
          </section>
        )}

        <details className="border-t border-[var(--border)] pt-4" open={errors.logoUrl ? true : undefined}>
          <summary className="cursor-pointer rounded-sm py-2 text-sm font-medium text-[var(--title)]">Personalizar ícone</summary>
          <div className="mt-2 motion-safe:animate-[fade-in_160ms_ease-out]">
            <ConnectorLogoField
              value={logoUrl}
              defaultLogoUrl={template.logoUrl}
              name={name || template.name}
              transport={template.transport}
              onChange={setLogoUrl}
              error={errors.logoUrl}
            />
          </div>
        </details>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] pt-4">
          <Button type="button" variant="outline" asChild>
            <Link href="/installations">Cancelar</Link>
          </Button>
          <Button type="submit" loading={saving}>
            Instalar conector
          </Button>
        </div>
      </form>
    </>
  );
}

export default function NewCatalogInstallationPage() {
  return (
    <Suspense fallback={<Skeleton className="h-72 w-full" />}>
      <ConfigureCatalogConnector />
    </Suspense>
  );
}
