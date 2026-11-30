'use client';

import { useMe } from '@/lib/auth';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ShieldAlert } from 'lucide-react';
import { toast } from 'react-toastify';
import { ClientSnippets } from '@/components/client-snippets';
import { CopyButton } from '@/components/copy-button';
import { McpPicker } from '@/components/mcp-picker';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import type { Grant, GrantScopeMap, InstallationSummary } from '@/lib/types';

const EXPIRY = [
  { label: 'Nunca', value: null },
  { label: '30 dias', value: 30 },
  { label: '90 dias', value: 90 },
  { label: '1 ano', value: 365 },
];

function initialScope(grant: Grant | null): GrantScopeMap {
  const map: GrantScopeMap = {};
  for (const i of grant?.installations ?? []) {
    map[i.id] = {
      allowedTools: i.allowedTools ?? null,
      allowedEndpoints: i.allowedEndpoints ?? null,
    };
  }
  return map;
}

/** Criação e edição de credencial em página própria: a lista de MCPs pode ser longa. */
export function GrantForm({ installations, grant }: { installations: InstallationSummary[]; grant: Grant | null }) {
  const me = useMe();
  const [manageCategories, setManageCategories] = useState(grant?.manageCategories ?? false);
  const router = useRouter();
  const [name, setName] = useState(grant?.name ?? '');
  const [scope, setScope] = useState<GrantScopeMap>(() => initialScope(grant));
  const [expires, setExpires] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [token, setToken] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    const payloadInstallations = Object.entries(scope).map(([installationId, entry]) => ({
      installationId,
      allowedTools: entry.allowedTools,
      allowedEndpoints: entry.allowedEndpoints,
    }));
    try {
      if (grant) {
        await api.patch(`/grants/${grant.id}`, { name, manageCategories, installations: payloadInstallations });
        toast.success('Credencial atualizada.');
        router.push('/credentials');
        return;
      }
      const res = await api.post<{ token: string }>('/grants', {
        name,
        installations: payloadInstallations,
        manageCategories,
        expiresInDays: expires,
      });
      setToken(res.token);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    }
    setSaving(false);
  }

  if (token) return <TokenReveal token={token} />;

  return (
    <form onSubmit={save} noValidate className="grid max-w-3xl gap-8">
      <div className="grid items-start gap-4 sm:grid-cols-[1fr_200px]">
        <FormField id="grant-name" label="Nome" required hint="Ex.: Claude Code · notebook" error={errors.name}>
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus={!grant} />
        </FormField>
        {!grant && (
          <FormField id="grant-exp" label="Expira em">
            <select
              className="h-9 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-white px-2 text-[13px]"
              value={expires ?? ''}
              onChange={(e) => setExpires(e.target.value ? Number(e.target.value) : null)}
            >
              {EXPIRY.map((o) => (
                <option key={o.label} value={o.value ?? ''}>{o.label}</option>
              ))}
            </select>
          </FormField>
        )}
      </div>

      <section className="grid gap-2">
        <div>
          <h2 className="text-[14px] font-semibold text-[var(--title)]">MCPs, tools e endpoints REST liberados</h2>
          <p className="text-[13px] text-[var(--muted)]">
            {grant?.type === 'oauth'
              ? 'O cliente OAuth só enxerga os MCPs marcados. Expanda cada MCP para escolher tools ou endpoints REST específicos.'
              : 'O agente com este token só enxerga os MCPs marcados. Expanda cada MCP para escolher tools ou endpoints REST específicos.'}
          </p>
        </div>
        {me.role === 'admin' && me.mfaEnabled && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={manageCategories} onChange={(e) => setManageCategories(e.target.checked)} />
            Permitir que esta credencial altere as categorias do catálogo
          </label>
        )}
        <McpPicker items={installations} value={scope} onChange={setScope} fill />
      </section>

      {/* Fixo no rodapé: com muitos MCPs, salvar fica sempre à mão. */}
      <div className="sticky bottom-0 z-10 flex justify-end gap-2 border-t border-[var(--border)] bg-white/95 py-3 backdrop-blur">
        <Button type="button" variant="outline" asChild>
          <Link href="/credentials">Cancelar</Link>
        </Button>
        <Button type="submit" loading={saving}>{grant ? 'Salvar' : 'Criar token'}</Button>
      </div>
    </form>
  );
}

function TokenReveal({ token }: { token: string }) {
  return (
    <div className="grid max-w-3xl gap-8">
      <section className="grid gap-2">
        <div>
          <h2 className="text-[14px] font-semibold text-[var(--title)]">Token criado</h2>
          <p className="text-[13px] text-[var(--muted)]">Copie agora. Por segurança, ele não aparece de novo.</p>
        </div>
        <div className="flex items-center gap-2 rounded-[var(--radius-control)] border border-[var(--warning-border)] bg-[var(--warning-soft)] p-2.5">
          <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--warning)]" aria-hidden="true" />
          <code className="code-block min-w-0 flex-1 truncate text-[var(--title)]">{token}</code>
          <CopyButton value={token} />
        </div>
      </section>
      <section className="grid gap-2">
        <h2 className="text-[14px] font-semibold text-[var(--title)]">Conecte seu cliente</h2>
        <ClientSnippets token={token} />
      </section>
      <div>
        <Button asChild>
          <Link href="/credentials">Já copiei</Link>
        </Button>
      </div>
    </div>
  );
}
