'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Globe, ShieldCheck } from 'lucide-react';
import { toast } from 'react-toastify';
import { HeaderFields, type HeaderRow } from '@/components/config-fields';
import { ConnectorLogoField } from '@/components/connector-logo';
import { OAuthClientFields, oauthPayload, validateRequiredOAuthClient, type OAuthClientValue } from '@/components/oauth-client-fields';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { slugify } from '@/lib/hooks';
import type { OAuthRegistrationInfo, UpstreamAuth } from '@/lib/types';
import { cn } from '@/lib/utils';

const EMPTY_OAUTH: OAuthClientValue = { clientId: '', clientSecret: '', scopes: '' };

export default function CustomRemoteConnectorPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [url, setUrl] = useState('');
  const [transport, setTransport] = useState<'http' | 'sse'>('http');
  const [auth, setAuth] = useState<UpstreamAuth>('none');
  const [headers, setHeaders] = useState<HeaderRow[]>([{ name: 'Authorization', value: '' }]);
  const [oauth, setOauth] = useState<OAuthClientValue>(EMPTY_OAUTH);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [registration, setRegistration] = useState<OAuthRegistrationInfo | null>(null);
  const needsClient = auth === 'oauth' && Boolean(registration?.needsClient);

  // Com OAuth escolhido, descobre (com debounce) se o provedor exige app OAuth próprio.
  useEffect(() => {
    setRegistration(null);
    if (auth !== 'oauth' || !/^https:\/\/[^\s/]+\.[^\s]+/i.test(url.trim())) return;
    let alive = true;
    const t = setTimeout(() => {
      api
        .post<OAuthRegistrationInfo>('/installations/oauth/probe', { url: url.trim() })
        .then((r) => alive && setRegistration(r))
        .catch(() => undefined);
    }, 600);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [auth, url]);

  function onName(v: string) {
    setName(v);
    if (!slugTouched) setSlug(slugify(v));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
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
        source: 'remote',
        name,
        slug,
        ...(logoUrl ? { logoUrl } : {}),
        url,
        transport,
        upstreamAuth: auth,
        ...(auth === 'headers'
          ? { headers: headers.filter((h) => h.name.trim()).map(({ name, value }) => ({ name, value })) }
          : {}),
        ...(auth === 'oauth' ? oauthPayload(oauth) : {}),
      });
      toast.success('Conector personalizado adicionado.');
      router.push(`/installations/${created.id}`);
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err));
    }
    setSaving(false);
  }

  return (
    <>
      <PageHeader
        title="Conectar por URL"
        breadcrumbs={[
          { label: 'Conectores', href: '/installations' },
          { label: 'Conectar por URL' },
        ]}
        description="Informe o endereço do servidor MCP e escolha como o Plugway vai se autenticar."
      />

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
          <FormField id="remote-name" label="Nome" required error={errors.name}>
            <Input placeholder="Ex.: Linear da Equipe" value={name} onChange={(e) => onName(e.target.value)} />
          </FormField>
          <FormField
            id="remote-slug"
            label="Identificador do agente (slug)"
            required
            error={errors.slug}
            hint="Usado pelos agentes para identificar este conector."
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

        <section className="grid gap-4 border-t border-[var(--border)] pt-5 sm:grid-cols-[1fr_180px]">
          <FormField
            id="remote-url"
            label="URL do servidor MCP"
            required
            error={errors.url}
            hint="Use o endereço HTTPS público fornecido pelo serviço."
          >
            <Input
              className="code-block"
              type="url"
              placeholder="https://mcp.exemplo.com/mcp"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </FormField>

          <FormField id="remote-transport" label="Transporte">
            <div className="flex h-8 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-0.5">
              {(['http', 'sse'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={transport === t}
                  onClick={() => setTransport(t)}
                  className={cn(
                    'flex-1 cursor-pointer rounded-[6px] text-[12px] font-medium uppercase transition-colors',
                    transport === t ? 'bg-[var(--surface)] text-[var(--title)]' : 'text-[var(--muted)] hover:text-[var(--title)]',
                  )}
                >
                  {t}
                </button>
              ))}
            </div>
          </FormField>
        </section>

        <section className="grid gap-4 border-t border-[var(--border)] pt-5">
          <div>
            <h2 className="text-base leading-6 font-semibold text-[var(--title)]">Autenticação</h2>
            <p className="mt-0.5 text-sm leading-5 text-[var(--muted)]">
              Escolha o método aceito pelo servidor.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Tipo de autenticação">
            {(
              [
                ['none', 'Sem autenticação', 'Servidor público ou aberto'],
                ['headers', 'Token ou chave de API', 'Enviados nos cabeçalhos HTTP'],
                ['oauth', 'OAuth 2.0', 'Autorização via navegador'],
              ] as const
            ).map(([val, title, desc]) => (
              <button
                key={val}
                type="button"
                role="radio"
                aria-checked={auth === val}
                onClick={() => setAuth(val)}
                className={cn(
                  'flex cursor-pointer flex-col items-start rounded-[var(--radius-control)] border p-3 text-left max-sm:justify-center max-sm:p-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]',
                  auth === val
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]',
                )}
              >
                <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--title)]">
                  {val === 'oauth' ? <ShieldCheck className="h-3.5 w-3.5 max-sm:hidden" /> : <Globe className="h-3.5 w-3.5 max-sm:hidden" />}
                  {title}
                </span>
                <span className="mt-0.5 text-[12px] text-[var(--muted)] max-sm:hidden">{desc}</span>
              </button>
            ))}
          </div>

          {auth === 'headers' && <div className="motion-safe:animate-[fade-in_160ms_ease-out]"><HeaderFields rows={headers} onChange={setHeaders} /></div>}
          {auth === 'oauth' && (
            <OAuthClientFields
              value={oauth}
              onChange={setOauth}
              errors={errors}
              callbackUrl={registration?.callbackUrl}
              required={needsClient}
              guide={registration?.guide}
            />
          )}
        </section>

        <details className="border-t border-[var(--border)] pt-4" open={errors.logoUrl ? true : undefined}>
          <summary className="cursor-pointer rounded-sm py-2 text-sm font-medium text-[var(--title)]">Personalizar ícone</summary>
          <div className="mt-2 motion-safe:animate-[fade-in_160ms_ease-out]">
            <ConnectorLogoField
              value={logoUrl}
              name={name || 'conector'}
              transport={transport}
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
            Conectar servidor
          </Button>
        </div>
      </form>
    </>
  );
}
