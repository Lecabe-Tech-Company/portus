'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';
import { Setting, fieldsGrid } from '@/components/settings/section';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { api, errorMessage } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { formatDate } from '@/lib/hooks';

const CONFIRMATION = 'EXCLUIR';

export function ExportData() {
  const me = useMe();
  return (
    <Setting title="Baixar meus dados"
      description={`Perfil, conectores, conexões e chamadas em um arquivo JSON. Segredos não entram. Conta criada em ${formatDate(me.createdAt, false)}.`}
      action={<Button variant="outline" asChild className="pointer-coarse:h-10"><a href="/api/account/export" download><Download aria-hidden="true" /> Baixar</a></Button>} />
  );
}

export function DeleteAccount() {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggle() {
    setOpen(!open);
    setPassword('');
    setConfirm('');
    setError(null);
  }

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
    <Setting title="Excluir conta" description="Apaga tudo na hora: conectores, conexões, chamadas e segredos. O registro de auditoria da company (quem mudou o quê) é mantido, sem o seu nome. Não dá para desfazer."
      action={<Button variant={open ? 'outline' : 'destructive-outline'} aria-expanded={open} onClick={toggle} className="pointer-coarse:h-10">{open ? 'Cancelar' : 'Excluir conta'}</Button>}>
      {open && (
        <form onSubmit={remove} noValidate className="rounded-[var(--radius-tile)] bg-[var(--tile)] p-4 motion-safe:animate-[fade-in_160ms_ease-out] sm:p-6">
          <p className="mb-4 text-[14px] text-[var(--title)] [overflow-wrap:anywhere]">Todos os agentes ligados a <strong className="font-semibold">{me.email}</strong> perdem o acesso no mesmo instante.</p>
          <div className={fieldsGrid}>
            <FormField id="del-pw" label="Senha" required error={error}>
              <Input className="h-10" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </FormField>
            <FormField id="del-confirm" label={`Digite "${CONFIRMATION}" para confirmar`} required>
              <Input className="h-10" autoComplete="off" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </FormField>
          </div>
          <Button type="submit" variant="destructive" loading={busy} disabled={confirm !== CONFIRMATION || !password} className="mt-4 pointer-coarse:h-10">Excluir para sempre</Button>
        </form>
      )}
    </Setting>
  );
}
