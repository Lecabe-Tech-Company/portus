'use client';

import Link from 'next/link';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Globe, Package, Search, ShieldCheck, Webhook } from 'lucide-react';
import { toast } from 'react-toastify';
import { ConfigFields, HeaderFields, type HeaderRow } from '@/components/config-fields';
import { ErrorState } from '@/components/empty-state';
import { OAuthClientFields, oauthPayload, type OAuthClientValue } from '@/components/oauth-client-fields';
import { PageHeader } from '@/components/page-header';
import { Panel, PanelHead } from '@/components/panel';
import { HttpMethodBadge, TRANSPORT_LABEL } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { slugify, useApi } from '@/lib/hooks';
import type { InstallationSummary, RestEndpointSummary, Template, UpstreamAuth } from '@/lib/types';
import { cn } from '@/lib/utils';

const EMPTY_OAUTH: OAuthClientValue = { clientId: '', clientSecret: '', scopes: '' };

function Choice({ active, onClick, icon: Icon, title, desc }: { active: boolean; onClick: () => void; icon: typeof Globe; title: string; desc: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'flex cursor-pointer gap-3 rounded-[var(--radius-card)] border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]',
        active ? 'border-[var(--accent)] bg-[var(--accent-soft)]' : 'border-[var(--border)] bg-white hover:bg-[var(--surface-muted)]',
      )}
    >
      <Icon className={cn('mt-0.5 h-4 w-4 shrink-0', active ? 'text-[var(--accent)]' : 'text-[var(--muted)]')} aria-hidden="true" />
      <span>
        <span className="block text-[13.5px] font-semibold text-[var(--title)]">{title}</span>
        <span className="mt-0.5 block text-[12.5px] leading-5 text-[var(--muted)]">{desc}</span>
      </span>
    </button>
  );
}

function NewInstallation() {
  const router = useRouter();
  const params = useSearchParams();
  const catalog = useApi<Template[]>('/catalog');
  const installs = useApi<InstallationSummary[]>('/installations');
  const endpoints = useApi<RestEndpointSummary[]>('/rest-endpoints');
  const [source, setSource] = useState<'template' | 'remote'>(params.get('source') === 'remote' ? 'remote' : 'template');
  const [query, setQuery] = useState('');
  const [templateId, setTemplateId] = useState<string | null>(params.get('template'));
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [url, setUrl] = useState('');
  const [transport, setTransport] = useState<'http' | 'sse'>('http');
  const [auth, setAuth] = useState<UpstreamAuth>('none');
  const [headers, setHeaders] = useState<HeaderRow[]>([{ name: 'Authorization', value: '' }]);
  const [oauth, setOauth] = useState<OAuthClientValue>(EMPTY_OAUTH);
  const [restrictEndpoints, setRestrictEndpoints] = useState(false);
  const [endpointIds, setEndpointIds] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const template = catalog.data?.find((t) => t.id === templateId) ?? null;
  const isBuiltin = source === 'template' && template?.transport === 'builtin';
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (catalog.data ?? []).filter((t) => !q || `${t.name} ${t.slug} ${t.description}`.toLowerCase().includes(q));
  }, [catalog.data, query]);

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
    setSaving(true);
    setErrors({});
    setError(null);
    const base = { slug, name };
    const body =
      source === 'template'
        ? {
            source,
            templateId,
            ...base,
            values,
            ...(template?.upstreamAuth === 'oauth' ? oauthPayload(oauth) : {}),
            ...(template?.transport === 'builtin' && restrictEndpoints ? { endpointIds } : {}),
          }
        : {
            source,
            ...base,
            url,
            transport,
            upstreamAuth: auth,
            headers: auth === 'headers' ? headers.filter((h) => h.name.trim()) : [],
            ...(auth === 'oauth' ? oauthPayload(oauth) : {}),
          };
    try {
      const res = await api.post<{ id: string }>('/installations', body);
      toast.success(isBuiltin ? 'Tool do Plugway instalada e pronta para uso.' : 'MCP instalado. Descobrindo as tools…');
      router.push(`/installations/${res.id}`);
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  const needsOauth = source === 'template' ? template?.upstreamAuth === 'oauth' : auth === 'oauth';
  const canSubmit = source === 'remote' || Boolean(template);

  return (
    <>
      <PageHeader title="Instalar MCP" back={{ label: 'Meus MCPs', href: '/installations' }} />
      <form onSubmit={submit} className="grid gap-5" noValidate>
        <div className="grid gap-3 sm:grid-cols-2">
          <Choice active={source === 'template'} onClick={() => setSource('template')} icon={Package} title="Do catálogo" desc="Tools do Plugway (REST), pacotes npm/PyPI revisados e MCPs remotos." />
          <Choice active={source === 'remote'} onClick={() => setSource('remote')} icon={Globe} title="MCP remoto por URL" desc="Qualquer servidor Streamable HTTP ou SSE." />
        </div>

        {source === 'template' && (
          <Panel>
            <PanelHead title="Escolha o MCP" description="Tools oficiais do Plugway e pacotes aprovados (incluindo os que você enviou).">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]" aria-hidden="true" />
                <Input aria-label="Buscar no catálogo" placeholder="Buscar" className="w-56 pl-8" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
            </PanelHead>
            {catalog.error && <div className="p-5"><ErrorState message={catalog.error} onRetry={catalog.reload} /></div>}
            {catalog.loading && <div className="p-5"><Skeleton className="h-32" /></div>}
            {catalog.data && !filtered.length && <p className="px-5 py-8 text-center text-[13px] text-[var(--muted)]">Nada no catálogo com esse nome. Envie o pacote em Catálogo.</p>}
            <ul className="max-h-80 divide-y divide-[var(--border)] overflow-y-auto" role="listbox" aria-label="Templates">
              {filtered.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={templateId === t.id}
                    onClick={() => {
                      setTemplateId(t.id);
                      setName(t.name);
                      setValues({});
                      if (!slugTouched) setSlug(t.slug);
                    }}
                    className={cn('flex w-full cursor-pointer items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-[var(--surface-muted)]', templateId === t.id && 'bg-[var(--accent-soft)] hover:bg-[var(--accent-soft)]')}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-[13.5px] font-medium text-[var(--title)]">
                        {t.name}
                        {t.transport === 'builtin' && <Badge variant="info">Tool do Plugway</Badge>}
                        {t.status === 'pending' && <Badge variant="warning">Em revisão</Badge>}
                        {t.upstreamAuth === 'oauth' && <Badge variant="outline">OAuth</Badge>}
                        {installs.data?.some((i) => i.template && (i.template.id === t.id || i.template.slug === t.slug)) && <Badge variant="positive">Instalado</Badge>}
                      </span>
                      <span className="block truncate text-[12.5px] text-[var(--muted)]">{t.description || t.packageRef || t.url}</span>
                    </span>
                    <span className="code-block hidden shrink-0 text-[11px] text-[var(--placeholder)] sm:block">{TRANSPORT_LABEL[t.transport]}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
        )}

        {source === 'remote' && (
          <Panel>
            <PanelHead title="Servidor remoto" description="URLs internas, privadas e de metadata de nuvem são bloqueadas." />
            <div className="grid gap-4 p-5">
              <FormField id="url" label="URL do MCP" required error={errors.url}>
                <Input className="code-block" placeholder="https://mcp.exemplo.com/mcp" value={url} onChange={(e) => setUrl(e.target.value)} />
              </FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField id="transport" label="Transporte">
                  <select className="h-8 rounded-[var(--radius-control)] border border-[var(--border)] bg-white px-2 text-[13px]" value={transport} onChange={(e) => setTransport(e.target.value as 'http' | 'sse')}>
                    <option value="http">Streamable HTTP</option>
                    <option value="sse">SSE (legado)</option>
                  </select>
                </FormField>
                <FormField id="auth" label="Autenticação">
                  <select className="h-8 rounded-[var(--radius-control)] border border-[var(--border)] bg-white px-2 text-[13px]" value={auth} onChange={(e) => setAuth(e.target.value as UpstreamAuth)}>
                    <option value="none">Nenhuma</option>
                    <option value="headers">Headers (API key, Bearer)</option>
                    <option value="oauth">OAuth</option>
                  </select>
                </FormField>
              </div>
              {auth === 'headers' && <HeaderFields rows={headers} onChange={setHeaders} />}
            </div>
          </Panel>
        )}

        {canSubmit && (
          <Panel>
            <PanelHead title="Identificação" description="O slug é como o agente chama este MCP: call_mcp_tool({ mcp: slug, … })." />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <FormField id="name" label="Nome" required error={errors.name}>
                <Input value={name} onChange={(e) => onName(e.target.value)} />
              </FormField>
              <FormField id="slug" label="Slug" required hint="2–40 letras minúsculas, números ou hífen." error={errors.slug}>
                <Input
                  className="code-block"
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value.toLowerCase());
                  }}
                />
              </FormField>
            </div>
          </Panel>
        )}

        {isBuiltin && (
          <Panel>
            <PanelHead
              title="Endpoints REST liberados"
              description="Por padrão, esta instalação enxerga todos os seus endpoints REST ativos. Você pode restringir a um subconjunto."
            >
              <Button variant="outline" size="sm" asChild>
                <Link href="/endpoints">
                  <Webhook /> Gerenciar endpoints
                </Link>
              </Button>
            </PanelHead>
            <div className="grid gap-3 p-5">
              <label className="flex cursor-pointer items-center gap-2.5 text-[13px] font-medium text-[var(--title)]">
                <Checkbox checked={!restrictEndpoints} onCheckedChange={(v) => setRestrictEndpoints(!v)} />
                Liberar todos os endpoints REST ativos (inclusive futuros)
              </label>
              {restrictEndpoints && (
                endpoints.data && endpoints.data.length > 0 ? (
                  <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-[var(--radius-control)] border border-[var(--border)]">
                    {endpoints.data.map((ep) => (
                      <li key={ep.id}>
                        <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-[var(--surface-muted)]">
                          <Checkbox
                            checked={endpointIds.includes(ep.id)}
                            onCheckedChange={(v) =>
                              setEndpointIds((prev) => (v ? [...prev, ep.id] : prev.filter((id) => id !== ep.id)))
                            }
                          />
                          <HttpMethodBadge method={ep.method} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-medium text-[var(--title)]">{ep.name}</span>
                            <span className="code-block block truncate text-[11.5px] text-[var(--muted)]">{ep.slug} · {ep.url}</span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[12.5px] text-[var(--muted)]">
                    Nenhum endpoint REST cadastrado ainda. Você pode instalar agora e cadastrar em{' '}
                    <Link href="/endpoints/new" className="font-medium text-[var(--accent)] hover:underline">Endpoints REST</Link>.
                  </p>
                )
              )}
            </div>
          </Panel>
        )}

        {source === 'template' && template && template.configSchema.length > 0 && (
          <Panel>
            <PanelHead title="Configuração" description="Segredos ficam cifrados e nunca voltam para a tela." />
            <div className="p-5">
              <ConfigFields schema={template.configSchema} values={values} onChange={setValues} errors={errors} />
            </div>
          </Panel>
        )}

        {needsOauth && (
          <Panel>
            <PanelHead title="OAuth" description="Depois de instalar, clique em Autorizar para conectar sua conta no provedor." />
            <div className="p-5">
              <OAuthClientFields value={oauth} onChange={setOauth} errors={errors} defaultScopes={template?.oauthScopes} templateClient={template?.hasStaticOAuthClient} />
            </div>
          </Panel>
        )}

        {error && <ErrorState message={error} />}
        <div className="flex items-center justify-between gap-3">
          <p className="flex items-center gap-1.5 text-[12.5px] text-[var(--muted)]">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {isBuiltin ? 'Chamadas REST passam por anti-SSRF, validação de schema e headers cifrados.' : 'Pacotes rodam isolados em sandbox.'}
          </p>
          <Button type="submit" size="lg" loading={saving} disabled={!canSubmit}>
            Instalar
          </Button>
        </div>
      </form>
    </>
  );
}

export default function NewInstallationPage() {
  return (
    <Suspense>
      <NewInstallation />
    </Suspense>
  );
}
