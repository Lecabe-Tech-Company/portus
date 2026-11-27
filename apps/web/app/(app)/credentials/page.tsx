'use client';

import { useState } from 'react';
import { KeyRound, Pencil, ShieldAlert, Trash2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { ClientSnippets } from '@/components/client-snippets';
import { CopyButton } from '@/components/copy-button';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { McpPicker } from '@/components/mcp-picker';
import { PageHeader } from '@/components/page-header';
import { Panel, PanelHead } from '@/components/panel';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { formatDate, relativeTime, useApi } from '@/lib/hooks';
import type { Grant, InstallationSummary } from '@/lib/types';

const EXPIRY = [
  { label: 'Nunca', value: null },
  { label: '30 dias', value: 30 },
  { label: '90 dias', value: 90 },
  { label: '1 ano', value: 365 },
];

function GrantDialog({
  open,
  onOpenChange,
  installations,
  grant,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  installations: InstallationSummary[];
  grant: Grant | null;
  onSaved: (token?: string) => void;
}) {
  const [name, setName] = useState(grant?.name ?? '');
  const [ids, setIds] = useState<string[]>(grant?.installations.map((i) => i.id) ?? []);
  const [expires, setExpires] = useState<number | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      if (grant) {
        await api.patch(`/grants/${grant.id}`, { name, installationIds: ids });
        onSaved();
      } else {
        const res = await api.post<{ token: string }>('/grants', { name, installationIds: ids, expiresInDays: expires });
        onSaved(res.token);
      }
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    }
    setSaving(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <form onSubmit={save} noValidate className="flex min-h-0 flex-col">
          <DialogHeader>
            <div>
              <DialogTitle>{grant ? 'Editar credencial' : 'Nova credencial'}</DialogTitle>
              <DialogDescription>
                {grant?.type === 'oauth' ? 'Ajuste os MCPs liberados para este cliente OAuth.' : 'O agente com este token só enxerga os MCPs marcados.'}
              </DialogDescription>
            </div>
          </DialogHeader>
          <DialogBody className="grid gap-4">
            <FormField id="grant-name" label="Nome" required hint="Ex.: Claude Code · notebook" error={errors.name}>
              <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </FormField>
            <div className="grid gap-2">
              <p className="text-[13px] font-medium text-[var(--title)]">MCPs liberados</p>
              <McpPicker items={installations} selected={ids} onChange={setIds} />
            </div>
            {!grant && (
              <FormField id="grant-exp" label="Expira em">
                <select
                  className="h-8 rounded-[var(--radius-control)] border border-[var(--border)] bg-white px-2 text-[13px]"
                  value={expires ?? ''}
                  onChange={(e) => setExpires(e.target.value ? Number(e.target.value) : null)}
                >
                  {EXPIRY.map((o) => (
                    <option key={o.label} value={o.value ?? ''}>{o.label}</option>
                  ))}
                </select>
              </FormField>
            )}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button type="submit" loading={saving}>{grant ? 'Salvar' : 'Criar token'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TokenDialog({ token, onClose }: { token: string | null; onClose: () => void }) {
  return (
    <Dialog open={Boolean(token)} onOpenChange={(v) => !v && onClose()}>
      <DialogContent size="lg">
        <DialogHeader>
          <div>
            <DialogTitle>Token criado</DialogTitle>
            <DialogDescription>Copie agora. Por segurança, ele não aparece de novo.</DialogDescription>
          </div>
        </DialogHeader>
        {token && (
          <DialogBody className="grid gap-5">
            <div className="flex items-center gap-2 rounded-[var(--radius-control)] border border-[var(--warning-border)] bg-[var(--warning-soft)] p-2.5">
              <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--warning)]" aria-hidden="true" />
              <code className="code-block min-w-0 flex-1 truncate text-[var(--title)]">{token}</code>
              <CopyButton value={token} />
            </div>
            <div>
              <p className="mb-2 text-[13px] font-medium text-[var(--title)]">Conecte seu cliente</p>
              <ClientSnippets token={token} />
            </div>
          </DialogBody>
        )}
        <DialogFooter>
          <Button onClick={onClose}>Já copiei</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function CredentialsPage() {
  const grants = useApi<Grant[]>('/grants');
  const installs = useApi<InstallationSummary[]>('/installations');
  const [dialog, setDialog] = useState<{ grant: Grant | null } | null>(null);
  const [token, setToken] = useState<string | null>(null);

  async function revoke(g: Grant) {
    const ok = await confirmAction({
      title: `Revogar ${g.name}?`,
      description: 'Agentes usando esta credencial perdem acesso na hora. Não dá para desfazer.',
      destructive: true,
      confirmLabel: 'Revogar',
    });
    if (!ok) return;
    try {
      await api.del(`/grants/${g.id}`);
      toast.success('Credencial revogada.');
      await grants.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const active = grants.data?.filter((g) => !g.revokedAt) ?? [];
  const revoked = grants.data?.filter((g) => g.revokedAt) ?? [];

  return (
    <>
      <PageHeader title="Credenciais" description="Tokens e conexões OAuth. Cada uma libera só os MCPs que você escolher.">
        <Button onClick={() => setDialog({ grant: null })} disabled={!installs.data}>Novo token</Button>
      </PageHeader>

      {grants.error && <ErrorState message={grants.error} onRetry={grants.reload} />}
      {grants.loading && <Skeleton className="h-48 w-full" />}
      {grants.data && !active.length && (
        <Panel>
          <EmptyState
            icon={KeyRound}
            title="Nenhuma credencial ativa"
            description="Crie um token para o seu agente, ou conecte um cliente com OAuth: ele aparece aqui depois da autorização."
            action={<Button onClick={() => setDialog({ grant: null })}>Criar token</Button>}
          />
        </Panel>
      )}
      {active.length > 0 && (
        <Panel>
          <ul className="divide-y divide-[var(--border)]">
            {active.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-strong)]">
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-[14px] font-medium text-[var(--title)]">
                    {g.name}
                    <Badge variant={g.type === 'oauth' ? 'info' : 'neutral'}>{g.type === 'oauth' ? `OAuth${g.clientName ? ` · ${g.clientName}` : ''}` : 'Token'}</Badge>
                    {g.expiresAt && <Badge variant="outline">expira {formatDate(g.expiresAt, false)}</Badge>}
                  </p>
                  <p className="mt-1 flex flex-wrap gap-1">
                    {g.installations.length ? (
                      g.installations.map((i) => (
                        <span key={i.id} className="code-block rounded border border-[var(--border)] px-1.5 text-[11px] text-[var(--text)]">{i.slug}</span>
                      ))
                    ) : (
                      <span className="text-[12px] text-[var(--warning)]">Nenhum MCP liberado</span>
                    )}
                  </p>
                </div>
                <div className="text-right text-[12px] text-[var(--muted)]">
                  <p className="code-block">{g.tokenPrefix}…</p>
                  <p>usado {relativeTime(g.lastUsedAt)}</p>
                </div>
                <div className="flex gap-1">
                  <IconButton aria-label={`Editar ${g.name}`} onClick={() => setDialog({ grant: g })}>
                    <Pencil />
                  </IconButton>
                  <IconButton aria-label={`Revogar ${g.name}`} onClick={() => revoke(g)}>
                    <Trash2 />
                  </IconButton>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {revoked.length > 0 && (
        <details className="mt-5">
          <summary className="cursor-pointer text-[13px] text-[var(--muted)] hover:text-[var(--title)]">Revogadas ({revoked.length})</summary>
          <Panel className="mt-3">
            <ul className="divide-y divide-[var(--border)]">
              {revoked.map((g) => (
                <li key={g.id} className="flex items-center justify-between px-5 py-2.5 text-[13px] text-[var(--muted)]">
                  <span className="line-through">{g.name}</span>
                  <span>revogada {formatDate(g.revokedAt)}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </details>
      )}

      <Panel className="mt-5">
        <PanelHead title="Conectar sem token (OAuth)" description="Clientes com OAuth abrem o Plugway para você escolher os MCPs na tela de consentimento." />
        <div className="p-5">
          <ClientSnippets initial="claude" />
        </div>
      </Panel>

      {dialog && installs.data && (
        <GrantDialog
          key={dialog.grant?.id ?? 'new'}
          open
          onOpenChange={(v) => !v && setDialog(null)}
          installations={installs.data}
          grant={dialog.grant}
          onSaved={async (t) => {
            setDialog(null);
            if (t) setToken(t);
            else toast.success('Credencial atualizada.');
            await grants.reload();
          }}
        />
      )}
      <TokenDialog token={token} onClose={() => setToken(null)} />
    </>
  );
}
