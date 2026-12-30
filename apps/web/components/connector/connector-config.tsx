'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'react-toastify';
import { Button } from '@/components/ui/button';
import { CodeCopyField } from '@/components/ui/code-copy-field';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { api, errorMessage } from '@/lib/api';
import { formatDate } from '@/lib/hooks';
import type { InstallationDetail, OAuthRegistrationInfo } from '@/lib/types';
import { connectorAddress, reconnectHref } from './connector-summary';
import { DetailsForm } from './details-form';
import { EndpointScope } from './endpoint-scope';
import { plural } from './format';

/** Configuração em seções abertas: dados, acesso ao provedor, endpoints (nativo), identificação e saída. */
export function ConnectorConfigTab({ inst, registration, connections, reload }: {
  inst: InstallationDetail;
  registration: OAuthRegistrationInfo | undefined;
  /** Conexões que usam o conector hoje; undefined enquanto não se sabe. */
  connections: number | undefined;
  reload: () => Promise<void>;
}) {
  return (
    <div className="min-h-0 flex-1 lg:overflow-y-auto lg:[scrollbar-width:thin]">
      <div className="max-w-[760px] pr-1">
        <DetailsForm key={inst.updatedAt} inst={inst} reload={reload} />
        {inst.transport === 'builtin'
          ? <EndpointsSection key={`endpoints-${inst.updatedAt}`} inst={inst} reload={reload} />
          : <AuthSection inst={inst} registration={registration} reload={reload} />}
        <Section title="Identificação" text={<>{inst.transport === 'builtin' ? 'Origem' : inst.template?.packageRef ? 'Pacote' : 'Endereço'}: <span className="font-mono">{connectorAddress(inst)}</span></>}>
          <CodeCopyField value={inst.id} ariaLabel="Copiar ID do conector" />
        </Section>
        <RemoveSection inst={inst} connections={connections} />
      </div>
    </div>
  );
}

function Section({ title, text, children }: { title: string; text: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border)] py-6">
      <div className="min-w-0 flex-[1_1_20rem]">
        <h2 className="text-[16px] leading-6 text-[var(--title)]">{title}</h2>
        <div className="mt-1 text-[13px] leading-5 text-[var(--muted)] [overflow-wrap:anywhere]">{text}</div>
      </div>
      <div className="flex max-w-full flex-wrap gap-2">{children}</div>
    </section>
  );
}

function authText(inst: InstallationDetail, registration?: OAuthRegistrationInfo) {
  const { oauth, config, template } = inst;
  if (oauth) {
    const client = oauth.clientId ? <>Usa o seu app OAuth, <span className="font-mono">{oauth.clientId}</span>.</> : oauth.templateClient || registration?.hasClient ? 'Usa o app OAuth do Plugway.' : registration?.needsClient ? 'O provedor exige um app OAuth seu.' : 'O Plugway se cadastra sozinho no provedor.';
    const state = oauth.connected ? `Você entrou na sua conta e o acesso se renova sozinho${oauth.expiresAt ? ` (o atual vale até ${formatDate(oauth.expiresAt)})` : ''}.` : 'Falta entrar na sua conta do provedor.';
    return <>{state} {client}{oauth.scopes && <> Escopos: <span className="font-mono">{oauth.scopes}</span>.</>}</>;
  }
  const names = template ? template.configSchema.map((field) => field.label) : config.headers.map((header) => header.name);
  if (!names.length) return 'O servidor não pede credencial.';
  return `${template ? 'Usa' : 'Envia em toda chamada'}: ${names.join(', ')}. Os segredos ficam cifrados e não aparecem de novo.`;
}

function AuthSection({ inst, registration, reload }: { inst: InstallationDetail; registration?: OAuthRegistrationInfo; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);

  async function disconnect() {
    const ok = await confirmAction({
      title: `Sair da conta em ${inst.name}?`,
      description: 'O Plugway apaga o acesso guardado. Os agentes ficam sem as ferramentas deste conector até você entrar de novo.',
      destructive: true,
      confirmLabel: 'Sair da conta',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api.post(`/installations/${inst.id}/oauth/disconnect`);
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setBusy(false);
  }

  const label = inst.oauth ? (inst.oauth.connected ? 'Entrar de novo' : 'Entrar') : 'Trocar acesso';
  return (
    <Section title="Autenticação" text={authText(inst, registration)}>
      {inst.oauth?.connected && <Button variant="ghost" className="max-lg:h-10" onClick={disconnect} loading={busy}>Sair da conta</Button>}
      <Button asChild variant="outline" className="max-lg:h-10"><Link href={reconnectHref(inst.id)}>{label}</Link></Button>
    </Section>
  );
}

function EndpointsSection({ inst, reload }: { inst: InstallationDetail; reload: () => Promise<void> }) {
  const [value, setValue] = useState<string[] | null>(inst.endpointIds?.length ? inst.endpointIds : null);
  const [saving, setSaving] = useState(false);
  // A API entende lista vazia como "todos"; por isso escolher nenhum não pode ser salvo.
  const invalid = value !== null && value.length === 0;

  async function save() {
    setSaving(true);
    try {
      await api.patch(`/installations/${inst.id}`, { endpointIds: value ?? [] });
      toast.success('Endpoints salvos.');
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setSaving(false);
  }

  return (
    <section className="grid gap-4 border-t border-[var(--border)] py-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-[1_1_20rem]">
          <h2 className="text-[16px] leading-6 text-[var(--title)]">Endpoints</h2>
          <p className="mt-1 text-[13px] text-[var(--muted)]">O que os agentes podem chamar das suas APIs por este conector.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="ghost" className="max-lg:h-10"><Link href="/endpoints">Abrir APIs</Link></Button>
          <Button asChild variant="ghost" className="max-lg:h-10"><Link href="/endpoints/new">Novo endpoint</Link></Button>
        </div>
      </div>
      <EndpointScope value={value} onChange={setValue} />
      <Button type="button" className="justify-self-start max-lg:h-10" onClick={save} loading={saving} disabled={invalid}>Salvar endpoints</Button>
    </section>
  );
}

function RemoveSection({ inst, connections }: { inst: InstallationDetail; connections: number | undefined }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function remove() {
    const ok = await confirmAction({
      title: `Desinstalar ${inst.name}?`,
      description: `${connections ? `${plural(connections, 'conexão perde', 'conexões perdem')} o acesso. ` : ''}Agentes que chamam ${inst.slug} passam a receber erro, e as credenciais guardadas são apagadas.`,
      destructive: true,
      confirmLabel: 'Desinstalar',
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api.del(`/installations/${inst.id}`);
      toast.success(`${inst.name} desinstalado.`);
      router.push('/installations');
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Section title="Desinstalar" text="Remove o conector, as credenciais dele e o acesso de todos os agentes.">
      <Button variant="destructive-outline" className="max-lg:h-10" onClick={remove} loading={busy}>Desinstalar</Button>
    </Section>
  );
}
