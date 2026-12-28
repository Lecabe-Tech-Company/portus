'use client';

import { useState } from 'react';
import { ChevronDown, Database, Download, KeyRound, Monitor, ShieldCheck, UserRound, type LucideIcon } from 'lucide-react';
import { toast } from 'react-toastify';
import { CopyButton } from '@/components/copy-button';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useAuth, useMe } from '@/lib/auth';
import { formatDate, relativeTime, useApi } from '@/lib/hooks';
import type { Me, Session } from '@/lib/types';

function SettingsSection({ id, title, description, icon: Icon, open, children }: {
  id?: string; title: React.ReactNode; description: string; icon: LucideIcon; open?: boolean; children: React.ReactNode;
}) {
  return (
    <details id={id} name="configuracoes" open={open} className="group min-w-0 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)]">
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-[inherit] px-4 py-4 hover:bg-[var(--surface-muted)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] sm:px-5 [&::-webkit-details-marker]:hidden">
        <Icon className="size-5 shrink-0 text-[var(--muted)]" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold text-[var(--title)]">{title}</span>
          <span className="mt-0.5 block break-words text-sm text-[var(--muted)] max-sm:hidden max-sm:group-open:block">{description}</span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-[var(--muted)] transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
      </summary>
      <div className="border-t border-[var(--border)]">{children}</div>
    </details>
  );
}

function Profile() {
  const me = useMe();
  const { setUser } = useAuth();
  const [name, setName] = useState(me.name);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.patch<{ user?: Me } & Partial<Me>>('/account', { name });
      setUser({ ...me, name: res.user?.name ?? res.name ?? name });
      toast.success('Perfil salvo.');
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    }
    setSaving(false);
  }
  return (
    <SettingsSection title="Perfil" description={me.email} icon={UserRound} open={me.mfaEnabled}>
      <form onSubmit={save} className="grid gap-4 p-5 sm:grid-cols-2" noValidate>
        <FormField id="name" label="Nome" required error={errors.name}>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField id="email" label="Email" hint="Para trocar o email, fale com o suporte.">
          <Input value={me.email} disabled />
        </FormField>
        <div className="sm:col-span-2 flex justify-end">
          <Button type="submit" loading={saving}>Salvar</Button>
        </div>
      </form>
    </SettingsSection>
  );
}

function Password() {
  const [f, setF] = useState({ currentPassword: '', newPassword: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      await api.post('/auth/password/change', f);
      toast.success('Senha alterada. As outras sessões foram encerradas.');
      setF({ currentPassword: '', newPassword: '' });
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    }
    setSaving(false);
  }
  return (
    <SettingsSection title="Senha" description="Altere a senha usada para entrar no Plugway." icon={KeyRound}>
      <form onSubmit={save} className="grid gap-4 p-5 sm:grid-cols-2" noValidate>
        <FormField id="cur" label="Senha atual" required error={errors.currentPassword}>
          <Input type="password" autoComplete="current-password" value={f.currentPassword} onChange={(e) => setF({ ...f, currentPassword: e.target.value })} />
        </FormField>
        <FormField id="new" label="Nova senha" required hint="Mínimo de 10 caracteres." error={errors.newPassword}>
          <Input type="password" autoComplete="new-password" value={f.newPassword} onChange={(e) => setF({ ...f, newPassword: e.target.value })} />
        </FormField>
        <div className="sm:col-span-2 flex justify-end">
          <Button type="submit" loading={saving}>Alterar senha</Button>
        </div>
      </form>
    </SettingsSection>
  );
}

function Mfa() {
  const me = useMe();
  const { refresh } = useAuth();
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [disable, setDisable] = useState(false);
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    try {
      setSetup(await api.post('/auth/mfa/setup'));
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setBusy(false);
  }
  async function enable(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.post<{ recoveryCodes: string[] }>('/auth/mfa/enable', { code });
      setCodes(res.recoveryCodes);
      setSetup(null);
      setCode('');
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    }
    setBusy(false);
  }
  async function turnOff(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/auth/mfa/disable', { password: pw, code });
      toast.success('MFA desativado.');
      setDisable(false);
      setPw('');
      setCode('');
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    }
    setBusy(false);
  }

  return (
    <SettingsSection id="mfa" icon={ShieldCheck} open={!me.mfaEnabled}
      title={<span className="flex flex-wrap items-center gap-2">Verificação em duas etapas {me.mfaEnabled ? <Badge variant="positive">Ativa</Badge> : <Badge variant="neutral">Desativada</Badge>}</span>}
      description="Um código do app autenticador (Google Authenticator, 1Password, Authy…) a cada login."
    >
      <div className="px-5 py-4 empty:hidden">
        {!me.mfaEnabled && !setup && <Button onClick={start} loading={busy}><ShieldCheck /> Ativar</Button>}
        {me.mfaEnabled && me.role !== 'admin' && !disable && <Button variant="outline" onClick={() => setDisable(true)}>Desativar</Button>}
      </div>
      {setup && (
        <form onSubmit={enable} className="grid gap-5 p-5 sm:grid-cols-[220px_1fr]" noValidate>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={setup.qr} alt="QR code para o app autenticador" width={220} height={220} className="rounded-md border border-[var(--border)]" />
          <div className="grid content-start gap-4">
            <p className="text-[13px] text-[var(--text)]">1. Escaneie o QR code. Sem câmera? Digite a chave:</p>
            <div className="flex items-center gap-2">
              <code className="code-block min-w-0 flex-1 break-all rounded-md border border-[var(--border)] bg-[var(--surface-footer)] px-2 py-1">{setup.secret}</code>
              <CopyButton value={setup.secret} />
            </div>
            <FormField id="mfa-code" label="2. Digite o código de 6 dígitos" required error={error}>
              <Input inputMode="numeric" autoComplete="one-time-code" className="code-block w-40 tracking-[0.2em]" value={code} onChange={(e) => setCode(e.target.value)} />
            </FormField>
            <div className="flex gap-2">
              <Button type="submit" loading={busy}>Confirmar</Button>
              <Button type="button" variant="outline" onClick={() => setSetup(null)}>Cancelar</Button>
            </div>
          </div>
        </form>
      )}
      {disable && (
        <form onSubmit={turnOff} className="grid gap-4 p-5 sm:grid-cols-2" noValidate>
          <FormField id="d-pw" label="Senha" required>
            <Input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
          </FormField>
          <FormField id="d-code" label="Código atual ou de recuperação" required error={error}>
            <Input autoComplete="one-time-code" className="code-block" value={code} onChange={(e) => setCode(e.target.value)} />
          </FormField>
          <div className="sm:col-span-2 flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDisable(false)}>Cancelar</Button>
            <Button type="submit" variant="destructive" loading={busy}>Desativar MFA</Button>
          </div>
        </form>
      )}
      {me.mfaEnabled && me.role === 'admin' && <p className="px-5 py-4 text-[12.5px] text-[var(--muted)]">Administradores precisam manter o MFA ativo.</p>}

      <Dialog open={Boolean(codes)} onOpenChange={(v) => !v && setCodes(null)}>
        <DialogContent size="sm">
          <DialogHeader>
            <div>
              <DialogTitle>Guarde seus códigos de recuperação</DialogTitle>
              <DialogDescription>Cada código vale uma vez, se você perder o celular. Eles não aparecem de novo.</DialogDescription>
            </div>
          </DialogHeader>
          <DialogBody>
            <ul className="code-block grid grid-cols-2 gap-2 rounded-md border border-[var(--border)] bg-[var(--surface-footer)] p-4 text-[13px]">
              {codes?.map((c) => <li key={c}>{c}</li>)}
            </ul>
          </DialogBody>
          <DialogFooter>
            <CopyButton value={codes?.join('\n') ?? ''} label="Copiar todos" />
            <Button onClick={() => setCodes(null)}>Guardei</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SettingsSection>
  );
}

function Sessions() {
  const { data } = useApi<Session[]>('/account/sessions');
  return (
    <SettingsSection title="Sessões ativas" description="Dispositivos com acesso à sua conta." icon={Monitor}>
      <ul className="divide-y divide-[var(--border)]">
        {data?.map((s) => (
          <li key={s.id} className="flex items-center gap-3 px-5 py-3 text-[13px]">
            <Monitor className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate text-[var(--title)]" title={s.userAgent ?? ''}>{s.userAgent?.slice(0, 90) ?? 'Dispositivo desconhecido'}</span>
            <span className="hidden text-[var(--muted)] sm:inline">{s.ip}</span>
            <span className="text-[var(--placeholder)]">ativa {relativeTime(s.lastSeenAt)}</span>
          </li>
        ))}
      </ul>
    </SettingsSection>
  );
}

function Danger() {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.del('/account', { password, confirm });
      window.location.href = '/';
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <SettingsSection title="Seus dados" description={`Conta criada em ${formatDate(me.createdAt, false)} · Exportação e exclusão de dados`} icon={Database}>
      <div className="divide-y divide-[var(--border)]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <p className="text-[13.5px] font-medium text-[var(--title)]">Exportar dados</p>
            <p className="text-[12.5px] text-[var(--muted)]">JSON com perfil, MCPs, credenciais e chamadas. Segredos não são incluídos.</p>
          </div>
          <Button variant="outline" asChild>
            <a href="/api/account/export" download><Download /> Exportar</a>
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div>
            <p className="text-[13.5px] font-medium text-[var(--danger)]">Excluir conta</p>
            <p className="text-[12.5px] text-[var(--muted)]">Apaga na hora MCPs, tokens, segredos e o histórico de chamadas. O registro de auditoria da company (quem mudou o quê) é mantido, sem o seu nome. Não dá para desfazer.</p>
          </div>
          <Button variant="destructive-outline" onClick={() => setOpen(true)}>Excluir conta</Button>
        </div>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent size="sm" role="alertdialog">
          <form onSubmit={remove} noValidate className="flex min-h-0 flex-col">
            <DialogHeader>
              <div>
                <DialogTitle>Excluir a conta {me.email}?</DialogTitle>
                <DialogDescription>Todos os agentes conectados perdem acesso imediatamente.</DialogDescription>
              </div>
            </DialogHeader>
            <DialogBody className="grid gap-4">
              <FormField id="del-pw" label="Senha" required>
                <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
              </FormField>
              <FormField id="del-confirm" label='Digite "EXCLUIR" para confirmar' required error={error}>
                <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              </FormField>
            </DialogBody>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
              <Button type="submit" variant="destructive" loading={busy} disabled={confirm !== 'EXCLUIR' || !password}>Excluir definitivamente</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </SettingsSection>
  );
}

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Configurações" />
      <div className="grid gap-3">
        <Profile />
        <Password />
        <Mfa />
        <Sessions />
        <Danger />
      </div>
    </>
  );
}
