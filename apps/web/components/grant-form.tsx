'use client';

import { SearchSelect } from '@/components/ui/search-select';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { toast } from 'react-toastify';
import { SkillPicker, type SkillOption } from '@/components/skill-picker';
import { ErrorState } from '@/components/empty-state';
import { useApi } from '@/lib/hooks';
import { McpPicker } from '@/components/mcp-picker';
import { PlatformConnect } from '@/components/platform-connect';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { CodeCopyField } from '@/components/ui/code-copy-field';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useMe } from '@/lib/auth';
import type { Grant, GrantScopeMap, InstallationSummary } from '@/lib/types';

type ExpiryMode = 'never' | '30' | '90' | '365' | 'date';

const SELECT_CLS =
  'h-8 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--title)] outline-none focus-visible:border-[var(--accent)] focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]';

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

function TokenReveal({ token }: { token: string }) {
  return (
    <div className="space-y-6">
      <div
        role="status"
        className="flex items-start gap-3 rounded-[var(--radius-control)] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-4 py-3 text-[13px] text-[var(--warning)]"
      >
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          Guarde este token agora. Por segurança ele <strong>não volta a aparecer</strong> depois que você sair desta
          página.
        </span>
      </div>

      <div className="space-y-2 border-y border-[var(--border)] py-4">
        <p className="eyebrow">Seu token de acesso</p>
        <CodeCopyField value={token} truncate={false} className="w-full justify-between px-3 py-2 text-[13px]" />
      </div>

      <section className="space-y-3">
        <div>
          <h2 className="text-[15px] font-semibold text-[var(--title)]">Conectar agora com este token</h2>
          <p className="text-[12.5px] text-[var(--muted)]">
            Escolha a plataforma para abrir o instalador já preenchido ou copiar a configuração pronta.
          </p>
        </div>
        <PlatformConnect token={token} />
      </section>

      <div className="flex justify-end border-t border-[var(--border)] pt-4">
        <Button asChild>
          <Link href="/credentials">Voltar para Credenciais</Link>
        </Button>
      </div>
    </div>
  );
}

/** Criação e edição de credencial em largura total (sem card), com expiração editável e Offcanvas de ferramentas. */
export function GrantForm({ installations, grant }: { installations: InstallationSummary[]; grant: Grant | null }) {
  const router = useRouter();
  const skills = useApi<SkillOption[]>('/grants/skills');
  const [skillIds, setSkillIds] = useState<string[]>(grant?.skillIds ?? []);
  const me = useMe();
  const isAdmin = me.role === 'admin';
  const [name, setName] = useState(grant?.name ?? '');
  const [scope, setScope] = useState<GrantScopeMap>(() => initialScope(grant));
  const [allowAdminTools, setAllowAdminTools] = useState(Boolean(grant?.allowAdminTools));
  const [expiryMode, setExpiryMode] = useState<ExpiryMode>(() => (grant?.expiresAt ? 'date' : 'never'));
  const [expiryDate, setExpiryDate] = useState<string>(() =>
    grant?.expiresAt ? new Date(grant.expiresAt).toISOString().slice(0, 10) : '',
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [token, setToken] = useState<string | null>(null);

  function computeExpiryPayload(): { expiresAt?: string | null; expiresInDays?: number | null } {
    if (expiryMode === 'never') return { expiresAt: null, expiresInDays: null };
    if (expiryMode === 'date') {
      if (!expiryDate) return { expiresAt: null, expiresInDays: null };
      const endOfDay = new Date(`${expiryDate}T23:59:59.000Z`);
      const days = Math.max(1, Math.ceil((endOfDay.getTime() - Date.now()) / 86400_000));
      return { expiresAt: endOfDay.toISOString(), expiresInDays: days };
    }
    const days = Number(expiryMode);
    return {
      expiresInDays: days,
      expiresAt: new Date(Date.now() + days * 86400_000).toISOString(),
    };
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    const payloadInstallations = Object.entries(scope).map(([installationId, entry]) => ({
      installationId,
      allowedTools: entry.allowedTools,
      allowedEndpoints: entry.allowedEndpoints,
    }));
    const exp = computeExpiryPayload();
    try {
      if (grant) {
        await api.patch(`/grants/${grant.id}`, {
          name,
          expiresAt: exp.expiresAt,
          installations: payloadInstallations,
          skillIds,
          ...(isAdmin ? { allowAdminTools } : {}),
        });
        toast.success('Credencial atualizada.');
        router.push('/credentials');
        return;
      }
      const res = await api.post<{ token: string }>('/grants', {
        name,
        installations: payloadInstallations,
        skillIds,
        expiresInDays: exp.expiresInDays ?? null,
        ...(isAdmin ? { allowAdminTools } : {}),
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
    <form onSubmit={save} noValidate className="grid w-full gap-8">
      <section className="grid items-start gap-4 border-b border-[var(--border)] pb-6 md:grid-cols-[1fr_220px_200px]">
        <FormField id="grant-name" label="Nome da credencial" required hint="Ex.: Claude Code · notebook" error={errors.name}>
          <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus={!grant} />
        </FormField>

        <FormField id="grant-exp-mode" label="Expiração">
          <SearchSelect
            className={SELECT_CLS}
            value={expiryMode}
            onValueChange={(nextValue) => {
              const next = nextValue as ExpiryMode;
              setExpiryMode(next);
              if (next === 'date' && !expiryDate) {
                setExpiryDate(new Date(Date.now() + 90 * 86400_000).toISOString().slice(0, 10));
              }
            }}
          >
            <option value="never">Nunca expira</option>
            <option value="30">30 dias</option>
            <option value="90">90 dias</option>
            <option value="365">1 ano</option>
            <option value="date">Data específica</option>
          </SearchSelect>
        </FormField>

        {expiryMode === 'date' && (
          <FormField id="grant-exp-date" label="Expira em">
            <Input
              type="date"
              value={expiryDate}
              min={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setExpiryDate(e.target.value)}
            />
          </FormField>
        )}
      </section>

      {isAdmin && (
        <section className="border-b border-[var(--border)] pb-6">
          <label className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-warm)]/40 px-4 py-3.5 transition-colors hover:border-[var(--accent)]">
            <Checkbox
              checked={allowAdminTools}
              onCheckedChange={(v) => setAllowAdminTools(Boolean(v))}
              className="mt-0.5"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
                <span className="text-[13.5px] font-semibold text-[var(--title)]">
                  Administração do Plugway via MCP
                </span>
                <Badge variant="golden">Somente admins</Badge>
              </div>
              <p className="mt-1 text-[12.5px] leading-5 text-[var(--muted)]">
                Libera o MCP <code className="code-block text-[var(--title)]">plugway-admin</code> (via{' '}
                <code className="code-block text-[var(--title)]">list_mcp_tools</code> e{' '}
                <code className="code-block text-[var(--title)]">call_mcp_tool</code>) nesta credencial para publicar e
                moderar MCPs no catálogo, cadastrar/gerenciar conectores, importar APIs por URL e gerenciar endpoints
                REST. Ative apenas em agentes confiáveis.
              </p>
            </div>
          </label>
        </section>
      )}

      <McpPicker items={installations} value={scope} onChange={setScope} />
      {skills.error && <ErrorState message={skills.error} onRetry={() => void skills.reload()} />}
      {skills.data && <SkillPicker items={skills.data} selected={skillIds} onChange={setSkillIds} />}

      <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] pt-4">
        <Button type="button" variant="outline" asChild>
          <Link href="/credentials">Cancelar</Link>
        </Button>
        <Button type="submit" loading={saving}>
          {grant ? 'Salvar credencial' : 'Gerar credencial'}
        </Button>
      </div>
    </form>
  );
}
