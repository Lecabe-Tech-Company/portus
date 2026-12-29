'use client';

import { SearchSelect } from '@/components/ui/search-select';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { toast } from 'react-toastify';
import { SkillPicker, type SkillOption } from '@/components/skill-picker';
import { ErrorState } from '@/components/empty-state';
import { useApi } from '@/lib/hooks';
import { ScopeEditor } from '@/components/scope-editor';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { SkeletonRows } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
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
  'h-8 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--title)] outline-none focus-visible:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]';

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

type Section = 'geral' | 'conectores' | 'skills';

/**
 * UX-01: criação e edição de credencial em seções que ocupam a altura da tela (sem página corrida).
 * Tools e endpoints na própria página (ScopeEditor), skills agrupadas, um único "Salvar" com o resumo
 * das alterações e aviso ao sair com alterações pendentes.
 */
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
  const [section, setSection] = useState<Section>(grant ? 'conectores' : 'geral');

  // Alterações pendentes: comparação com o estado inicial, por área.
  const [initial] = useState(() => ({
    name: grant?.name ?? '', scope: JSON.stringify(initialScope(grant)), skills: [...(grant?.skillIds ?? [])].sort().join(','),
    admin: Boolean(grant?.allowAdminTools), expiry: grant?.expiresAt ? new Date(grant.expiresAt).toISOString().slice(0, 10) : 'never',
  }));
  const changes = [
    name !== initial.name && 'nome',
    (expiryMode === 'never' ? 'never' : expiryMode === 'date' ? expiryDate : expiryMode) !== initial.expiry && 'expiração',
    JSON.stringify(scope) !== initial.scope && 'conectores e tools',
    [...skillIds].sort().join(',') !== initial.skills && 'skills',
    allowAdminTools !== initial.admin && 'admin',
  ].filter(Boolean) as string[];
  const dirty = changes.length > 0 && !saving && !token;
  useLeaveGuard(dirty);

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
    } catch (err) {
      const fields = fieldErrors(err);
      setErrors(fields);
      if (fields.name) setSection('geral');
      toast.error(errorMessage(err));
    }
    setSaving(false);
  }

  if (token) return <TokenReveal token={token} />;

  const linked = Object.keys(scope).length;
  const sections: { id: Section; label: string; count?: number; alert?: boolean }[] = [
    { id: 'geral', label: 'Geral', alert: Boolean(errors.name) },
    { id: 'conectores', label: 'Conectores e tools', count: linked },
    { id: 'skills', label: 'Skills', count: skillIds.length },
  ];

  return (
    <form onSubmit={save} noValidate className="flex min-h-0 w-full flex-1 flex-col gap-3">
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[200px_minmax(0,1fr)]">
        <nav aria-label="Seções da credencial" className="grid grid-cols-3 gap-1 lg:flex lg:flex-col" role="tablist">
          {sections.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={section === s.id}
              onClick={() => setSection(s.id)}
              className={cn(
                'flex min-w-0 items-center justify-between gap-2 rounded-[var(--radius-control)] px-3 py-2 text-left text-[13.5px] max-lg:flex-col max-lg:items-start max-lg:gap-0 max-lg:px-2 max-lg:text-[12.5px] max-lg:leading-tight',
                section === s.id ? 'bg-[var(--surface-warm)] font-semibold text-[var(--title)]' : 'text-[var(--text)] hover:bg-[var(--surface-muted)]',
              )}
            >
              <span className="flex items-center gap-1.5">
                {s.label}
                {s.alert && <span className="size-1.5 rounded-full bg-[var(--danger)]" aria-label="com erro" />}
              </span>
              {s.count !== undefined && <span className="tabular-nums text-[12px] text-[var(--muted)]">{s.count}</span>}
            </button>
          ))}
        </nav>

        <div className="flex min-h-0 min-w-0 flex-col">
          {section === 'geral' && (
            <div className="grid max-w-3xl content-start gap-5">
              <div className="grid items-start gap-4 md:grid-cols-[1fr_220px_200px]">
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
                    <Input type="date" value={expiryDate} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setExpiryDate(e.target.value)} />
                  </FormField>
                )}
              </div>

              {isAdmin && (
                <label className="flex cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-warm)]/40 px-4 py-3.5 transition-colors hover:border-[var(--accent)]">
                  <Checkbox checked={allowAdminTools} onCheckedChange={(v) => setAllowAdminTools(Boolean(v))} className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-[var(--accent-strong)]" aria-hidden="true" />
                      <span className="text-[13.5px] font-semibold text-[var(--title)]">Administração do Plugway via MCP</span>
                      <Badge variant="highlight">Somente admins</Badge>
                    </div>
                    <p className="mt-1 text-[12.5px] leading-5 text-[var(--muted)]">
                      Libera o MCP <code className="code-block text-[var(--title)]">plugway-admin</code> nesta credencial para publicar e moderar
                      conectores, importar APIs e gerenciar endpoints. Ative apenas em agentes confiáveis.
                    </p>
                  </div>
                </label>
              )}

              {!grant && (
                <p className="text-[12.5px] text-[var(--muted)]">
                  Próximo passo: escolha em <button type="button" className="font-medium text-[var(--accent-strong)] underline" onClick={() => setSection('conectores')}>Conectores e tools</button> o que esta credencial pode usar.
                </p>
              )}
            </div>
          )}

          {section === 'conectores' && <ScopeEditor items={installations} value={scope} onChange={setScope} />}

          {section === 'skills' && (
            <>
              {skills.error && <ErrorState message={skills.error} onRetry={() => void skills.reload()} />}
              {!skills.data && !skills.error && <SkeletonRows count={6} rowHeight={40} />}
              {skills.data && <SkillPicker items={skills.data} selected={skillIds} onChange={setSkillIds} selectAllRevision />}
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border)] pt-3">
        <p className="mr-auto text-[12.5px] text-[var(--muted)]" role="status">
          {changes.length ? <>Alterações não salvas em <strong className="text-[var(--title)]">{changes.join(', ')}</strong>.</> : grant ? 'Nenhuma alteração pendente.' : 'Preencha o nome e escolha o acesso.'}
        </p>
        <Button type="button" variant="outline" asChild>
          <Link href="/credentials">{changes.length ? 'Descartar' : 'Voltar'}</Link>
        </Button>
        <Button type="submit" loading={saving} disabled={Boolean(grant) && !changes.length}>
          {grant ? 'Salvar credencial' : 'Gerar credencial'}
        </Button>
      </div>
    </form>
  );
}

/** Aviso ao sair com alterações pendentes: fechar/recarregar a aba e cliques em links internos. */
function useLeaveGuard(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      e.preventDefault();
      e.stopPropagation();
      void confirmAction({
        title: 'Sair sem salvar?',
        description: 'As alterações desta credencial serão perdidas.',
        confirmLabel: 'Sair sem salvar',
        destructive: true,
      }).then((ok) => {
        if (ok) {
          window.removeEventListener('beforeunload', onBeforeUnload);
          window.location.assign(url.href);
        }
      });
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [active]);
}
