'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ShieldCheck } from 'lucide-react';
import { Logo } from '@/components/brand';
import { SkillPicker, type SkillOption } from '@/components/skill-picker';
import { McpPicker } from '@/components/mcp-picker';
import { FormAlert } from '@/components/auth/auth-field';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, api, errorMessage } from '@/lib/api';
import { fetchMe } from '@/lib/auth';
import type { EndpointScopeSummary, GrantScopeMap, InstallationStatus, ToolSummary, Transport } from '@/lib/types';

type Request = {
  clientName: string;
  redirectHost: string;
  scopes: string[];
  skills: SkillOption[];
  canGrantAdminTools?: boolean;
  installations: {
    id: string;
    slug: string;
    name: string;
    transport?: Transport;
    status: InstallationStatus;
    tools?: ToolSummary[];
    endpoints?: EndpointScopeSummary[];
  }[];
};

function Consent() {
  const id = useSearchParams().get('req') ?? '';
  return <ConsentRequest key={id} id={id} />;
}

function isCurrent(id: string, signal: AbortSignal) {
  return !signal.aborted && window.location.pathname === '/oauth/consent'
    && (new URLSearchParams(window.location.search).get('req') ?? '') === id;
}

function ConsentRequest({ id }: { id: string }) {
  const lifetime = useRef<AbortController | null>(null);
  const [req, setReq] = useState<Request | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [skillIds, setSkillIds] = useState<string[]>([]);
  const [scope, setScope] = useState<GrantScopeMap>({});
  const [name, setName] = useState('');
  const [allowAdminTools, setAllowAdminTools] = useState(false);
  const [busy, setBusy] = useState<'approve' | 'deny' | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    (async () => {
      const me = await fetchMe();
      if (!isCurrent(id, controller.signal)) return;
      const here = encodeURIComponent(window.location.pathname + window.location.search);
      if (me.mfaPending) return void (window.location.href = `/mfa?next=${here}`);
      if (!me.user) return void (window.location.href = `/login?next=${here}`);
      try {
        const r = await api.get<Request>(`/oauth/requests/${encodeURIComponent(id)}`);
        if (!isCurrent(id, controller.signal)) return;
        setReq(r);
        setName(r.clientName);
        const initial: GrantScopeMap = {};
        for (const i of r.installations) {
          if (i.status !== 'disabled') initial[i.id] = { allowedTools: null, allowedEndpoints: null };
        }
        setScope(initial);
      } catch (err) {
        if (!isCurrent(id, controller.signal)) return;
        setError(err instanceof ApiError && err.status === 404 ? 'Este pedido de autorização expirou. Volte ao seu cliente e conecte de novo.' : errorMessage(err));
      }
    })();
    return () => controller.abort();
  }, [id]);

  async function decide(kind: 'approve' | 'deny') {
    const signal = lifetime.current?.signal;
    if (!signal || !isCurrent(id, signal)) return;
    setBusy(kind);
    setError(null);
    try {
      const installations = Object.entries(scope).map(([installationId, entry]) => ({
        installationId,
        allowedTools: entry.allowedTools,
        allowedEndpoints: entry.allowedEndpoints,
      }));
      const res = await api.post<{ redirectUrl: string }>(
        `/oauth/requests/${encodeURIComponent(id)}/${kind}`,
        kind === 'approve' ? { installations, skillIds, name, ...(req?.canGrantAdminTools ? { allowAdminTools } : {}) } : {},
      );
      if (isCurrent(id, signal)) window.location.href = res.redirectUrl;
    } catch (err) {
      if (!isCurrent(id, signal)) return;
      setError(errorMessage(err));
      setBusy(null);
    }
  }

  if (error && !req) return <FormAlert>{error}</FormAlert>;
  if (!req) return <Skeleton className="h-80" />;

  return (
    <div className="grid gap-6">
      <div className="border-b border-[var(--border)] pb-4">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--title)]">
          <span className="text-[var(--accent-strong)]">{req.clientName}</span> quer acessar seus recursos do Plugway
        </h1>
        <p className="mt-1.5 text-[13.5px] text-[var(--muted)]">
          Depois de autorizar, você volta para <strong className="code-block text-[var(--title)]">{req.redirectHost}</strong>. O cliente só vê os conectores, ferramentas, endpoints e skills liberados abaixo.
        </p>
      </div>

      {req.canGrantAdminTools && (
        <label className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-warm)]/40 px-4 py-3.5 transition-colors hover:border-[var(--accent)]">
          <Checkbox
            checked={allowAdminTools}
            onCheckedChange={(v) => setAllowAdminTools(Boolean(v))}
            className="mt-0.5"
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13.5px] font-semibold text-[var(--title)]">
                Administração do Plugway via MCP
              </span>
            </div>
            <p className="mt-1 text-[12.5px] leading-5 text-[var(--muted)]">
              Permite que o cliente publique MCPs no catálogo, cadastre conectores e importe APIs por URL.
            </p>
          </div>
        </label>
      )}

      <McpPicker items={req.installations} value={scope} onChange={setScope} />
      <SkillPicker items={req.skills ?? []} selected={skillIds} onChange={setSkillIds} />

      <div className="max-w-md">
        <FormField id="cname" label="Nome desta credencial" hint="Use um nome que ajude a reconhecer este cliente.">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
      </div>

      <p className="flex items-start gap-2 text-[12.5px] text-[var(--muted)]">
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--positive)]" aria-hidden="true" />
        O cliente recebe um token temporário renovável. Você pode revogar esse acesso em Credenciais.
      </p>

      {error && <FormAlert>{error}</FormAlert>}
      <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-4">
        <Button variant="outline" size="lg" onClick={() => decide('deny')} loading={busy === 'deny'} disabled={Boolean(busy)}>
          Negar
        </Button>
        <Button size="lg" onClick={() => decide('approve')} loading={busy === 'approve'} disabled={Boolean(busy)}>
          Autorizar
        </Button>
      </div>
    </div>
  );
}

export default function ConsentPage() {
  return (
    <main className="min-h-screen bg-[var(--background)] px-4 py-10">
      <div className="mx-auto max-w-4xl">
        <div className="mb-6 flex justify-center">
          <Logo href={null} />
        </div>
        <div className="rounded-[var(--radius-modal)] border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8">
          <Suspense>
            <Consent />
          </Suspense>
        </div>
      </div>
    </main>
  );
}
