'use client';

import { useState } from 'react';
import { toast } from 'react-toastify';
import { CopyButton } from '@/components/copy-button';
import { RecoveryCodesDialog } from '@/components/settings/recovery-codes-dialog';
import { Setting, fieldsGrid } from '@/components/settings/section';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { api, errorMessage } from '@/lib/api';
import { useAuth, useMe } from '@/lib/auth';
import { useInitialFocus } from '@/lib/use-initial-focus';

type Setup = { secret: string; qr: string };

/** Passo a passo para ligar: ler o QR code e provar que o aplicativo gera o código certo. */
function EnableForm({ setup, onCancel, onEnabled }: { setup: Setup; onCancel: () => void; onEnabled: (codes: string[]) => void }) {
  const firstField = useInitialFocus<HTMLInputElement>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function enable(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { recoveryCodes } = await api.post<{ recoveryCodes: string[] }>('/auth/mfa/enable', { code });
      onEnabled(recoveryCodes);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={enable} noValidate className="grid gap-6 motion-safe:animate-[fade-in_160ms_ease-out] sm:grid-cols-[200px_minmax(0,1fr)]">
      {/* O QR code precisa de fundo claro nos dois temas para a câmera ler. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={setup.qr} alt="QR code para o aplicativo de autenticação" width={200} height={200} className="rounded-[var(--radius-card)] bg-white p-2" />
      <div className="grid content-start gap-4">
        <div className="grid gap-2 text-[14px]">
          <p>1. Leia o QR code no aplicativo de autenticação. Sem câmera, digite a chave:</p>
          <div className="flex items-center gap-2 rounded-[var(--radius-control)] bg-[var(--tile)] p-2 pl-3">
            <code className="code-block min-w-0 flex-1 break-all text-[var(--title)]">{setup.secret}</code>
            <CopyButton value={setup.secret} />
          </div>
        </div>
        <FormField id="mfa-code" label="2. Digite os 6 números que ele mostrar" required error={error}>
          <Input ref={firstField} inputMode="numeric" autoComplete="one-time-code" className="code-block h-10 w-40 tracking-[0.2em]" value={code} onChange={(e) => setCode(e.target.value)} />
        </FormField>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={busy} className="pointer-coarse:h-10">Confirmar</Button>
          <Button type="button" variant="ghost" onClick={onCancel} className="pointer-coarse:h-10">Cancelar</Button>
        </div>
      </div>
    </form>
  );
}

function DisableForm({ onCancel, onDisabled }: { onCancel: () => void; onDisabled: () => void }) {
  const [password, setPassword] = useState('');
  const firstField = useInitialFocus<HTMLInputElement>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function disable(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/auth/mfa/disable', { password, code });
      toast.success('Verificação em duas etapas desativada.');
      onDisabled();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={disable} noValidate className="motion-safe:animate-[fade-in_160ms_ease-out]">
      <p className="mb-4 text-[14px]">Sem ela, a senha sozinha já abre a sua conta.</p>
      <div className={fieldsGrid}>
        <FormField id="d-pw" label="Senha" required>
          <Input ref={firstField} className="h-10" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </FormField>
        <FormField id="d-code" label="Código atual ou de recuperação" required error={error}>
          <Input autoComplete="one-time-code" className="code-block h-10" value={code} onChange={(e) => setCode(e.target.value)} />
        </FormField>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="submit" variant="destructive" loading={busy} className="pointer-coarse:h-10">Desativar</Button>
        <Button type="button" variant="ghost" onClick={onCancel} className="pointer-coarse:h-10">Cancelar</Button>
      </div>
    </form>
  );
}

export function MfaSetting() {
  const me = useMe();
  const { refresh } = useAuth();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [disabling, setDisabling] = useState(false);
  const [starting, setStarting] = useState(false);
  const required = me.mfaEnabled && me.role === 'admin';

  async function start() {
    setStarting(true);
    try {
      setSetup(await api.post<Setup>('/auth/mfa/setup'));
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setStarting(false);
  }

  function action() {
    if (!me.mfaEnabled && !setup) return <Button onClick={start} loading={starting} className="pointer-coarse:h-10">Ativar</Button>;
    if (me.mfaEnabled && !required && !disabling) return <Button variant="outline" onClick={() => setDisabling(true)} className="pointer-coarse:h-10">Desativar</Button>;
    return null;
  }

  return (
    <Setting id="mfa" title="Verificação em duas etapas"
      status={<StatusBadge tone={me.mfaEnabled ? 'positive' : 'neutral'} label={me.mfaEnabled ? 'Ativa' : 'Desativada'} className="font-sans [font-stretch:100%]" />}
      description={required ? 'Quem administra precisa manter a verificação ativa.' : 'Além da senha, um código do aplicativo de autenticação (Google Authenticator, 1Password, Authy) a cada entrada.'}
      action={action()}>
      {setup ? (
        <EnableForm setup={setup} onCancel={() => setSetup(null)} onEnabled={(next) => { setCodes(next); setSetup(null); void refresh(); }} />
      ) : disabling ? (
        <DisableForm onCancel={() => setDisabling(false)} onDisabled={() => { setDisabling(false); void refresh(); }} />
      ) : null}
      <RecoveryCodesDialog codes={codes} onClose={() => setCodes(null)} />
    </Setting>
  );
}
