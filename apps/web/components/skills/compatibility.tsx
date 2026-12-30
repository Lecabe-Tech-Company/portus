'use client';

import { useState } from 'react';
import { toast } from 'react-toastify';
import { ErrorState } from '@/components/empty-state';
import { StatusBadge, type StatusTone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { api, errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/hooks';
import type { CompatibilityCheck, SkillRevision } from '@/lib/skill-packages';
import { Section } from './section';

type Client = CompatibilityCheck['client'];
type Outcome = CompatibilityCheck['status'];

export const CLIENT_LABEL: Record<Client, string> = { codex: 'Codex', 'claude-code': 'Claude Code' };
const OUTCOMES: Record<Outcome, { label: string; tone: StatusTone }> = {
  passed: { label: 'Confirmado', tone: 'positive' },
  limited: { label: 'Com limitação', tone: 'warning' },
  failed: { label: 'Falhou', tone: 'destructive' },
};

/** Onde a revisão já foi testada e o que aconteceu. O teste mais recente de cada cliente dá o estado. */
export function Compatibility({ revision, reload }: { revision: SkillRevision; reload: () => Promise<void> }) {
  return (
    <Section title="Funciona em">
      <ul>
        {(Object.keys(CLIENT_LABEL) as Client[]).map((client) => {
          const checks = revision.checks.filter((check) => check.client === client);
          return (
            <li key={client} className="border-t border-[var(--border)] py-2">
              <div className="flex flex-wrap items-center justify-between gap-x-4">
                <h4 className="font-[475] text-[var(--title)]">{CLIENT_LABEL[client]}</h4>
                <StatusBadge {...(checks[0] ? OUTCOMES[checks[0].status] : { label: 'Ainda não testada' })} />
              </div>
              {checks.map((check) => (
                <div key={check.id} className="mt-1 [overflow-wrap:anywhere]">
                  <p className="text-[var(--title)]">{check.action}: {OUTCOMES[check.status].label.toLowerCase()}</p>
                  <p>{check.evidence}</p>
                  <p className="text-[12px] text-[var(--muted)]">{check.clientVersion}, {check.platform}, {formatDate(check.createdAt)}{check.installer && `, ${check.installer}`}</p>
                </div>
              ))}
            </li>
          );
        })}
      </ul>
      <details>
        <summary className="py-1 font-[475] text-[var(--accent-strong)]">Registrar teste em Windows x64</summary>
        <CheckForm revisionId={revision.id} reload={reload} />
      </details>
    </Section>
  );
}

function CheckForm({ revisionId, reload }: { revisionId: string; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [client, setClient] = useState<Client>('codex');
  const [status, setStatus] = useState<Outcome>('passed');

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setError('');
    setBusy(true);
    try {
      await api.post(`/skills/revisions/${revisionId}/checks`, { ...Object.fromEntries(new FormData(form)), client, status, platform: 'win32-x64' });
      await reload();
      form.reset();
      toast.success('Teste registrado nesta revisão.');
    } catch (cause) { setError(errorMessage(cause)); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={save} className="mt-2 grid gap-4">
      <FormField id="client" label="Cliente"><SearchSelect value={client} onValueChange={(value) => setClient(value as Client)}>{Object.entries(CLIENT_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</SearchSelect></FormField>
      <FormField id="version" label="Versão do cliente"><Input name="clientVersion" required /></FormField>
      <FormField id="action" label="Ação testada"><Input name="action" required placeholder="Gerar um plano no projeto" /></FormField>
      <FormField id="outcome" label="Resultado"><SearchSelect value={status} onValueChange={(value) => setStatus(value as Outcome)}>{Object.entries(OUTCOMES).map(([value, { label }]) => <option key={value} value={value}>{label}</option>)}</SearchSelect></FormField>
      <FormField id="installer" label="Instalador utilizado" optional><Input name="installer" /></FormField>
      <FormField id="evidence" label="O que aconteceu"><Input name="evidence" required placeholder="Arquivo gerado, saída ou limitação" /></FormField>
      {error && <ErrorState message={error} />}
      <Button variant="outline" className="justify-self-start" loading={busy}>Salvar teste</Button>
    </form>
  );
}
