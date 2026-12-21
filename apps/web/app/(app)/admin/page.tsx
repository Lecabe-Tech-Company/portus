'use client';

import { SearchSelect } from '@/components/ui/search-select';

import Link from 'next/link';
import { useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { toast } from 'react-toastify';
import { ConnectorLogo, TemplateLogoDialog } from '@/components/connector-logo';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Panel, PanelHead, Stat } from '@/components/panel';
import { TRANSPORT_LABEL } from '@/components/status';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { api, errorMessage } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { formatDate, useApi } from '@/lib/hooks';
import type { AdminUser, Template } from '@/lib/types';
import { ConnectorGuides, hasGuides } from '@/components/connector-guides';

type OfficialStatus = { slug: string; name: string; provider: string; envVars: string[]; automatic: boolean; credentials: boolean; pinned: boolean; available: boolean };

/** RN-OC-046: oficiais e o que falta para cada um aparecer no catálogo deste ambiente. */
function OfficialConnectors() {
  const list = useApi<OfficialStatus[]>('/admin/official-connectors');
  if (list.error) return <ErrorState message={list.error} onRetry={list.reload} />;
  const rows = list.data ?? [];
  const missing = [...new Set(rows.filter((r) => !r.credentials).flatMap((r) => r.envVars))];
  return (
    <Panel>
      <PanelHead
        title="Conectores oficiais"
        description="O catálogo exibe os conectores com issuer fixado. Apps OAuth manuais também exigem as credenciais do provedor no ambiente."
      />
      {missing.length > 0 && (
        <div className="mx-4 mb-3 rounded-[var(--radius-control)] border border-[var(--warning)]/40 bg-[var(--warning-soft)] px-3 py-2 text-[12.5px] text-[var(--title)]">
          Variáveis pendentes neste ambiente: {missing.map((v) => <code key={v} className="code-block mx-0.5">{v}</code>)}
        </div>
      )}
      <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
        {rows.map((r) => (
          <div key={r.slug} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-[13px]">
            <span className="min-w-40 flex-1 font-medium text-[var(--title)]">{r.name}</span>
            <span className="text-[var(--muted)]">{r.provider}</span>
            <Badge variant={r.credentials ? 'positive' : 'warning'}>{r.automatic ? 'OAuth automático' : r.credentials ? 'Credenciais ok' : 'Sem credenciais'}</Badge>
            <Badge variant={r.pinned ? 'positive' : 'warning'}>{r.pinned ? 'Issuer fixado' : 'Issuer não fixado'}</Badge>
            <Badge variant={r.available ? 'positive' : 'neutral'}>{r.available ? 'No catálogo' : 'Oculto'}</Badge>
          </div>
        ))}
      </div>
    </Panel>
  );
}

type Stats = { users: number; installations: number; pendingTemplates: number; calls24h: number };

function ReviewDialog({ t, action, onClose, onDone }: { t: Template; action: 'approve' | 'reject'; onClose: () => void; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      await api.post(`/admin/templates/${t.id}/${action}`, { note: note || undefined });
      toast.success(action === 'approve' ? 'Aprovado.' : 'Recusado.');
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setBusy(false);
  }
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent size="sm">
        <DialogHeader>
          <div>
            <DialogTitle>{action === 'approve' ? `Aprovar ${t.name}?` : `Recusar ${t.name}?`}</DialogTitle>
            <DialogDescription className="code-block break-all">{t.packageRef ?? t.url}</DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody>
          <FormField id="note" label="Nota para o autor" required={action === 'reject'} optional={action === 'approve'}>
            <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </FormField>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button variant={action === 'reject' ? 'destructive' : 'default'} loading={busy} disabled={action === 'reject' && !note.trim()} onClick={submit}>
            {action === 'approve' ? 'Aprovar' : 'Recusar'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function OAuthClientDialog({ t, onClose, onDone }: { t: Template; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ clientId: '', clientSecret: '', scopes: t.oauthScopes ?? '' });
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    try {
      await api.patch(`/admin/templates/${t.id}/oauth-client`, { clientId: f.clientId || null, clientSecret: f.clientSecret || undefined, scopes: f.scopes || undefined });
      toast.success('App OAuth salvo.');
      onDone();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setBusy(false);
  }
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <div>
            <DialogTitle>App OAuth de {t.name}</DialogTitle>
            <DialogDescription>
              Usado por todos que instalarem este MCP sem trazer o próprio client. Cadastre no provedor a URL de callback{' '}
              <code className="code-block">/api/oauth/upstream/callback</code> do Plugway.
            </DialogDescription>
          </div>
        </DialogHeader>
        <DialogBody className="grid gap-4">
          <p className="text-[12.5px] text-[var(--muted)]">{t.hasStaticOAuthClient ? 'Já existe um client configurado. Salvar substitui. Client ID vazio remove.' : 'Nenhum client configurado: usuários dependem de DCR ou do próprio app.'}</p>
          <FormField id="a-cid" label="Client ID">
            <Input className="code-block" value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })} />
          </FormField>
          <FormField id="a-sec" label="Client secret" optional>
            <Input type="password" className="code-block" value={f.clientSecret} onChange={(e) => setF({ ...f, clientSecret: e.target.value })} />
          </FormField>
          <FormField id="a-scopes" label="Escopos padrão" optional>
            <Input className="code-block" value={f.scopes} onChange={(e) => setF({ ...f, scopes: e.target.value })} />
          </FormField>
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button loading={busy} onClick={submit}>Salvar</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const TSTATUS = { pending: ['warning', 'Em revisão'], approved: ['positive', 'Aprovado'], rejected: ['destructive', 'Recusado'] } as const;

function Templates({ onChanged }: { onChanged?: () => void }) {
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected' | ''>('pending');
  const { data, error, loading, reload } = useApi<Template[]>(`/admin/templates${status ? `?status=${status}` : ''}`);
  const [review, setReview] = useState<{ t: Template; action: 'approve' | 'reject' } | null>(null);
  const [oauth, setOauth] = useState<Template | null>(null);
  const [logoTarget, setLogoTarget] = useState<Template | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function remove(t: Template) {
    const desc =
      t.installCount > 0
        ? `Este MCP será removido do catálogo e ${t.installCount} ${t.installCount === 1 ? 'instalação ativa será removida e desconectada' : 'instalações ativas serão removidas e desconectadas'}. Essa ação não pode ser desfeita.`
        : 'Este MCP será removido permanentemente do catálogo. Essa ação não pode ser desfeita.';
    const ok = await confirmAction({ title: `Excluir ${t.name}?`, description: desc, destructive: true, confirmLabel: 'Excluir' });
    if (!ok) return;
    setDeletingId(t.id);
    try {
      await api.del(`/admin/templates/${t.id}`);
      toast.success('Template excluído.');
      await reload();
      onChanged?.();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setDeletingId(null);
  }

  return (
    <Panel>
      <PanelHead title="Templates" description="Confira pacote, versão exata e campos antes de aprovar.">
        <SearchSelect aria-label="Status" className="h-8 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--title)]" value={status} onValueChange={(nextValue) => setStatus(nextValue as typeof status)}>
          <option value="pending">Em revisão</option>
          <option value="approved">Aprovados</option>
          <option value="rejected">Recusados</option>
          <option value="">Todos</option>
        </SearchSelect>
      </PanelHead>
      {error && <div className="p-5"><ErrorState message={error} onRetry={reload} /></div>}
      {loading && <div className="p-5"><Skeleton className="h-32" /></div>}
      {data && !data.length && <p className="px-5 py-8 text-center text-[13px] text-[var(--muted)]">Nada por aqui.</p>}
      <ul className="divide-y divide-[var(--border)]">
        {data?.map((t) => {
          const [tone, label] = TSTATUS[t.status];
          return (
            <li key={t.id} className="grid gap-2 px-5 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <ConnectorLogo logoUrl={t.logoUrl} name={t.name} transport={t.transport} size="sm" />
                <span className="text-[14px] font-medium text-[var(--title)]">{t.name}</span>
                <span className="code-block text-[11.5px] text-[var(--muted)]">{t.slug}</span>
                <StatusBadge tone={tone} label={label} />
                <Badge variant="outline">{TRANSPORT_LABEL[t.transport]}</Badge>
                {t.visibility === 'private' && <Badge variant="neutral">Privado</Badge>}
                {t.supersedesId && <Badge variant="info">Nova versão</Badge>}
                {t.upstreamAuth === 'oauth' && <Badge variant={t.hasStaticOAuthClient ? 'positive' : 'warning'}>OAuth {t.hasStaticOAuthClient ? 'com app' : 'sem app'}</Badge>}
              </div>
              <code className="code-block break-all text-[12px] text-[var(--title)]">{t.packageRef ?? t.url}{t.args.length ? ` ${t.args.join(' ')}` : ''}</code>
              {t.description && <p className="text-[12.5px] text-[var(--muted)]">{t.description}</p>}
              {hasGuides(t) && (
                <details className="text-[12.5px]">
                  <summary className="cursor-pointer select-none font-medium text-[var(--title)]">Ver guias e vídeo</summary>
                  <div className="mt-2">
                    <ConnectorGuides name={t.name} setupGuide={t.setupGuide} usageGuide={t.usageGuide} videoUrl={t.videoUrl} />
                  </div>
                </details>
              )}
              {t.configSchema.length > 0 && (
                <p className="flex flex-wrap gap-1">
                  {t.configSchema.map((c) => (
                    <span key={c.key} className="code-block rounded border border-[var(--border)] px-1.5 text-[11px]">{c.target}:{c.name || c.key}{c.secret ? ' · segredo' : ''}</span>
                  ))}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] text-[var(--placeholder)]">
                  {t.author ? `${t.author.name} · ${t.author.email ?? ''}` : 'Plugway'} · {formatDate(t.createdAt)} · {t.installCount} {t.installCount === 1 ? 'instalação' : 'instalações'}
                </span>
                <span className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => setLogoTarget(t)}>Logo</Button>
                  {t.upstreamAuth === 'oauth' && <Button size="sm" variant="outline" onClick={() => setOauth(t)}>App OAuth</Button>}
                  {t.transport !== 'builtin' && t.status !== 'rejected' && <Button size="sm" variant="destructive-outline" onClick={() => setReview({ t, action: 'reject' })}>Recusar</Button>}
                  {t.transport !== 'builtin' && t.status !== 'approved' && <Button size="sm" onClick={() => setReview({ t, action: 'approve' })}>Aprovar</Button>}
                  {t.transport !== 'builtin' && <Button size="sm" variant="destructive-outline" loading={deletingId === t.id} onClick={() => remove(t)}>Excluir</Button>}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      {review && <ReviewDialog {...review} onClose={() => setReview(null)} onDone={() => { setReview(null); void reload(); onChanged?.(); }} />}
      {oauth && <OAuthClientDialog t={oauth} onClose={() => setOauth(null)} onDone={() => { setOauth(null); void reload(); }} />}
      {logoTarget && (
        <TemplateLogoDialog
          template={logoTarget}
          onClose={() => setLogoTarget(null)}
          onSaved={() => {
            setLogoTarget(null);
            void reload();
          }}
        />
      )}
    </Panel>
  );
}

function Users() {
  const me = useMe();
  const [q, setQ] = useState('');
  const { data, reload } = useApi<AdminUser[]>(`/admin/users${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  async function toggle(u: AdminUser) {
    const suspend = !u.suspendedAt;
    if (suspend) {
      const ok = await confirmAction({ title: `Suspender ${u.email}?`, description: 'Sessões e MCPs em execução são encerrados. As credenciais param de funcionar.', destructive: true, confirmLabel: 'Suspender' });
      if (!ok) return;
    }
    try {
      await api.post(`/admin/users/${u.id}/${suspend ? 'suspend' : 'unsuspend'}`);
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }
  return (
    <Panel>
      <PanelHead title="Usuários">
        <Input aria-label="Buscar usuário" placeholder="Nome ou email" className="w-56" value={q} onChange={(e) => setQ(e.target.value)} />
      </PanelHead>
      <ul className="divide-y divide-[var(--border)]">
        {data?.map((u) => (
          <li key={u.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-[13px]">
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 font-medium text-[var(--title)]">
                {u.name}
                {u.role === 'admin' && <Badge variant="info">admin</Badge>}
                {u.suspendedAt && <Badge variant="destructive">suspenso</Badge>}
                {!u.emailVerifiedAt && <Badge variant="warning">email pendente</Badge>}
                {u.mfaEnabledAt && <Badge variant="positive">MFA</Badge>}
              </p>
              <p className="text-[12.5px] text-[var(--muted)]">{u.email}</p>
            </div>
            <span className="tabular text-[12px] text-[var(--muted)]">{u.installations} MCPs · {u.grants} credenciais</span>
            <span className="text-[12px] text-[var(--placeholder)]">{formatDate(u.createdAt, false)}</span>
            {u.id !== me.id && (
              <Button size="sm" variant={u.suspendedAt ? 'outline' : 'destructive-outline'} onClick={() => toggle(u)}>
                {u.suspendedAt ? 'Reativar' : 'Suspender'}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export default function AdminPage() {
  const me = useMe();
  const stats = useApi<Stats>(me.role === 'admin' && me.mfaEnabled ? '/admin/stats' : null);

  if (me.role !== 'admin') return <ErrorState message="Somente administradores." />;
  if (!me.mfaEnabled) {
    return (
      <>
        <PageHeader title="Administração" />
        <Panel className="flex flex-wrap items-center gap-3 p-5 text-[13.5px]">
          <ShieldAlert className="h-5 w-5 text-[var(--warning)]" aria-hidden="true" />
          <span className="flex-1">Ative a verificação em duas etapas para acessar o painel admin.</span>
          <Button asChild><Link href="/settings#mfa">Ativar MFA</Link></Button>
        </Panel>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Administração" description="Revise conectores enviados ao catálogo e gerencie o acesso dos usuários." />
      {stats.data && (
        <Panel className="mb-5">
          <div className="grid grid-cols-2 md:grid-cols-4 md:divide-x divide-[var(--border)]">
            <Stat label="Usuários" value={stats.data.users} />
            <Stat label="Instalações" value={stats.data.installations} />
            <Stat label="Templates em revisão" value={stats.data.pendingTemplates} tone={stats.data.pendingTemplates ? 'danger' : undefined} />
            <Stat label="Chamadas (24 h)" value={stats.data.calls24h} />
          </div>
        </Panel>
      )}
      <Tabs defaultValue="templates">
        <TabsList aria-label="Áreas da administração">
          <TabsTrigger value="templates">Catálogo</TabsTrigger>
          <TabsTrigger value="users">Usuários</TabsTrigger>
          <TabsTrigger value="official">Conectores oficiais</TabsTrigger>
        </TabsList>
        <TabsContent value="templates" className="mt-5"><Templates onChanged={() => void stats.reload()} /></TabsContent>
        <TabsContent value="users" className="mt-5"><Users /></TabsContent>
        <TabsContent value="official" className="mt-5"><OfficialConnectors /></TabsContent>
      </Tabs>
    </>
  );
}
