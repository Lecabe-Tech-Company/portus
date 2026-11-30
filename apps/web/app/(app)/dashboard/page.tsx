'use client';

import Link from 'next/link';
import { Check, ShieldAlert } from 'lucide-react';
import { ClientSnippets } from '@/components/client-snippets';
import { PageHeader } from '@/components/page-header';
import { Panel, PanelHead, Stat } from '@/components/panel';
import { ErrorState } from '@/components/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import { UsageOverview } from '@/components/usage-overview';
import { useMe } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import type { Grant, InstallationSummary } from '@/lib/types';
import { cn } from '@/lib/utils';

interface AccountTokenTotal {
  inputTokens: string;
  outputTokens: string;
  totalTokens: string;
}

const tokenFormat = new Intl.NumberFormat('pt-BR');

function TokenTotalCard() {
  const { data, error, loading, reload } = useApi<AccountTokenTotal>('/stats/tokens/total');
  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading || !data) return <Skeleton className="h-36 w-full" />;
  return (
    <Panel>
      <PanelHead title="Tokens movimentados na conta" description="Acumulado de entrada e saída, independente dos últimos 7 dias.">
        <Link href="/tokens" className="text-[12.5px] font-medium text-primary hover:underline">Ver detalhes</Link>
      </PanelHead>
      <Stat
        label="Total acumulado"
        value={tokenFormat.format(BigInt(data.totalTokens))}
        hint={`${tokenFormat.format(BigInt(data.inputTokens))} entrada · ${tokenFormat.format(BigInt(data.outputTokens))} saída`}
      />
      <p className="px-5 pb-4 text-[12px] text-[var(--muted)]">Histórico disponível na implantação + novas chamadas. Inclui estimativas; não é uma métrica de cobrança.</p>
    </Panel>
  );
}

function Steps({ installs, grants }: { installs: number; grants: number }) {
  const steps = [
    { done: installs > 0, title: 'Instale um MCP', desc: 'Escolha no catálogo ou aponte para um MCP remoto.', href: '/installations/new', cta: 'Instalar' },
    { done: grants > 0, title: 'Crie uma credencial', desc: 'Um token com os MCPs que o agente pode usar.', href: '/credentials', cta: 'Criar' },
    { done: false, title: 'Conecte seu agente', desc: 'Copie a configuração do seu cliente abaixo.', href: '#conectar', cta: 'Ver' },
  ];
  return (
    <Panel>
      <PanelHead title="Primeiros passos" description="Três passos até o seu agente chamar o primeiro MCP." />
      <ol className="divide-y divide-[var(--border)]">
        {steps.map((s, i) => (
          <li key={s.title} className="flex items-center gap-4 px-5 py-3.5">
            <span
              className={cn(
                'grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12px] font-semibold',
                s.done ? 'bg-[var(--positive-soft)] text-[var(--positive)]' : 'border border-[var(--border)] text-[var(--muted)]',
              )}
            >
              {s.done ? <Check className="h-3.5 w-3.5" aria-label="Feito" /> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className={cn('text-[13.5px] font-medium', s.done ? 'text-[var(--muted)] line-through' : 'text-[var(--title)]')}>{s.title}</p>
              <p className="text-[12.5px] text-[var(--muted)]">{s.desc}</p>
            </div>
            {!s.done && (
              <Link href={s.href} className="inline-flex h-8 items-center rounded-md border border-[var(--border)] px-3 text-[12.5px] font-medium text-[var(--title)] hover:bg-[var(--surface-muted)]">
                {s.cta}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </Panel>
  );
}

export default function DashboardPage() {
  const me = useMe();
  const installs = useApi<InstallationSummary[]>('/installations');
  const grants = useApi<Grant[]>('/grants');
  const firstName = me.name.split(' ')[0];
  const nInst = installs.data?.length ?? 0;
  const nGrants = grants.data?.filter((g) => !g.revokedAt).length ?? 0;
  const ready = installs.data && grants.data;

  return (
    <>
      <PageHeader title={`Olá, ${firstName}`} description="O que seus agentes fizeram nos últimos 7 dias." action={{ label: 'Instalar MCP', href: '/installations/new' }} />
      {me.role === 'admin' && !me.mfaEnabled && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-4 py-3 text-[13px] text-[var(--warning)]">
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">Administradores precisam do MFA ativo para abrir o painel admin.</span>
          <Link href="/settings#mfa" className="font-medium underline underline-offset-2">Ativar MFA</Link>
        </div>
      )}
      <div className="grid gap-5">
        {ready && (nInst === 0 || nGrants === 0) && <Steps installs={nInst} grants={nGrants} />}
        <TokenTotalCard />
        <UsageOverview days={7} compact />
        <Panel id="conectar">
          <PanelHead title="Conecte seu agente" description="Use OAuth (sem token) ou cole um token criado em Credenciais." />
          <div className="p-5">
            <ClientSnippets />
          </div>
        </Panel>
      </div>
    </>
  );
}
