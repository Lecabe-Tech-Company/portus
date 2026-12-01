'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Check, ShieldAlert, X } from 'lucide-react';
import { ErrorState } from '@/components/empty-state';
import { SearchSelect } from '@/components/ui/search-select';
import { PageHeader } from '@/components/page-header';
import { PlatformConnect } from '@/components/platform-connect';
import { Button } from '@/components/ui/button';
import { KpiStrip } from '@/components/ui/kpi-strip';
import { Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import type { Grant, InstallationSummary } from '@/lib/types';
import { cn } from '@/lib/utils';

interface DashboardUsage {
  days: number;
  from: string;
  to: string;
  totals: {
    calls: number;
    errors: number;
    errorRate: number;
    p50Ms: number;
    p95Ms: number;
    inTokens: number;
    outTokens: number;
    totalTokens: number;
    accountInputTokens: string;
    accountOutputTokens: string;
    accountTotalTokens: string;
  };
  byDay: { day: string; calls: number; errors: number }[];
  byGrant: { grantId: string | null; grantName: string; calls: number; errors: number; share: number }[];
  activeGrants: number;
}

type Preset = '1' | '7' | '30' | 'custom';

const nf = new Intl.NumberFormat('pt-BR');
const cf = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 });
const selectCls =
  'h-8 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[12.5px] text-[var(--title)] outline-none focus-visible:border-[var(--accent)] focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]';

function isoDaysAgo(daysAgo: number) {
  return new Date(Date.now() - daysAgo * 86400_000).toISOString().slice(0, 10);
}

function DailyCallsChart({ data }: { data: DashboardUsage['byDay'] }) {
  const max = Math.max(1, ...data.map((d) => d.calls));
  const fmt = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' });

  if (!data.length || data.every((d) => d.calls === 0)) {
    return (
      <div className="flex h-48 items-center justify-center text-[13px] text-[var(--muted)]">
        Nenhuma chamada registrada neste período.
      </div>
    );
  }

  return (
    <div className="pt-4">
      <div
        className="flex h-44 items-end gap-1.5"
        role="img"
        aria-label={`Chamadas por dia: ${data.map((d) => `${d.day} ${d.calls}`).join(', ')}`}
      >
        {data.map((d) => {
          const ok = Math.max(0, d.calls - d.errors);
          const okPct = (ok / max) * 100;
          const errPct = (d.errors / max) * 100;
          return (
            <div
              key={d.day}
              className="group flex h-full flex-1 flex-col justify-end"
              title={`${fmt.format(new Date(d.day))}: ${nf.format(d.calls)} chamadas (${nf.format(d.errors)} com erro)`}
            >
              {d.calls > 0 ? (
                <div className="flex h-full flex-col justify-end">
                  {d.errors > 0 && (
                    <span
                      className="w-full rounded-t-[3px] bg-[var(--terracotta)] transition-opacity group-hover:opacity-80"
                      style={{ height: `${Math.max(errPct, 3)}%` }}
                    />
                  )}
                  {ok > 0 && (
                    <span
                      className={cn(
                        'w-full bg-[var(--chart-1)] transition-opacity group-hover:opacity-80',
                        d.errors === 0 && 'rounded-t-[3px]',
                      )}
                      style={{ height: `${Math.max(okPct, 3)}%` }}
                    />
                  )}
                </div>
              ) : (
                <span className="h-[2px] w-full bg-[var(--border)]" />
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-2.5 flex items-center justify-between text-[11.5px] text-[var(--muted)]">
        <span>{data[0] && fmt.format(new Date(data[0].day))}</span>
        <span className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <i className="size-2 rounded-sm bg-[var(--chart-1)]" aria-hidden="true" /> OK
          </span>
          <span className="inline-flex items-center gap-1.5">
            <i className="size-2 rounded-sm bg-[var(--terracotta)]" aria-hidden="true" /> Erro
          </span>
        </span>
        <span>{data.at(-1) && fmt.format(new Date(data.at(-1)!.day))}</span>
      </div>
    </div>
  );
}

function CallsByGrantChart({
  data,
  selectedGrantId,
  onSelectGrant,
}: {
  data: DashboardUsage['byGrant'];
  selectedGrantId: string;
  onSelectGrant: (grantId: string) => void;
}) {
  if (!data.length) {
    return (
      <div className="flex h-48 items-center justify-center text-[13px] text-[var(--muted)]">
        Nenhuma chamada por credencial neste período.
      </div>
    );
  }

  const max = Math.max(1, ...data.map((g) => g.calls));
  const top = data.slice(0, 8);

  return (
    <ul className="space-y-3 pt-4">
      {top.map((g) => {
        const pct = Math.max(4, Math.round((g.calls / max) * 100));
        const active = Boolean(g.grantId && selectedGrantId === g.grantId);
        return (
          <li key={g.grantId ?? g.grantName}>
            <button
              type="button"
              disabled={!g.grantId}
              onClick={() => g.grantId && onSelectGrant(active ? '' : g.grantId)}
              className={cn(
                'group block w-full text-left transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]',
                g.grantId ? 'cursor-pointer' : 'cursor-default',
              )}
              title={g.grantId ? 'Clique para filtrar por esta credencial' : undefined}
            >
              <div className="mb-1 flex items-baseline justify-between gap-2 text-[12.5px]">
                <span className={cn('truncate font-medium', active ? 'text-[var(--accent)]' : 'text-[var(--title)]')}>
                  {g.grantName}
                </span>
                <span className="tabular shrink-0 text-[12px] text-[var(--muted)]">
                  <strong className="font-semibold text-[var(--title)]">{nf.format(g.calls)}</strong>{' '}
                  ({Math.round(g.share * 100)}%)
                  {g.errors > 0 && <span className="ml-1.5 text-[var(--danger)]">· {g.errors} err</span>}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
                <div
                  className={cn(
                    'h-full rounded-full transition-all',
                    active ? 'bg-[#F4B13B]' : 'bg-[var(--chart-1)] group-hover:bg-[var(--accent-light)]',
                  )}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function OnboardingStrip({ installs, grants }: { installs: number; grants: number }) {
  const steps = [
    { done: installs > 0, title: 'Instale um conector ou API', href: '/installations', cta: 'Conectores' },
    { done: grants > 0, title: 'Crie uma credencial', href: '/credentials/new', cta: 'Nova credencial' },
    { done: false, title: 'Conecte seu agente abaixo', href: '#conectar', cta: 'Ver opções' },
  ];
  return (
    <section className="mb-6 border-y border-[var(--border)] bg-[var(--surface-warm)]/45 px-4 py-3.5 sm:px-5">
      <p className="eyebrow mb-2.5">Primeiros passos</p>
      <ol className="grid gap-3 md:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.title} className="flex items-center gap-3">
            <span
              className={cn(
                'grid size-6 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold',
                s.done
                  ? 'bg-[var(--positive-soft)] text-[var(--positive)]'
                  : 'border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--title)]',
              )}
            >
              {s.done ? <Check className="h-3.5 w-3.5" aria-label="Concluído" /> : i + 1}
            </span>
            <span className={cn('min-w-0 flex-1 text-[13px]', s.done ? 'text-[var(--muted)] line-through' : 'font-medium text-[var(--title)]')}>
              {s.title}
            </span>
            {!s.done && (
              <Link
                href={s.href}
                className="shrink-0 text-[12px] font-medium text-[var(--accent)] underline-offset-4 hover:underline"
              >
                {s.cta}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function DashboardPage() {
  const me = useMe();
  const installs = useApi<InstallationSummary[]>('/installations');
  const grants = useApi<Grant[]>('/grants');

  const [preset, setPreset] = useState<Preset>('7');
  const [from, setFrom] = useState(() => isoDaysAgo(7));
  const [to, setTo] = useState(() => isoDaysAgo(0));
  const [installationId, setInstallationId] = useState('');
  const [grantId, setGrantId] = useState('');

  const usagePath = useMemo(() => {
    const qs = new URLSearchParams();
    if (preset === 'custom') {
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
    } else {
      qs.set('days', preset);
    }
    if (installationId) qs.set('installationId', installationId);
    if (grantId) qs.set('grantId', grantId);
    return `/stats/usage?${qs.toString()}`;
  }, [preset, from, to, installationId, grantId]);

  const logFilters = new URLSearchParams();
  if (installationId) logFilters.set('installationId', installationId);
  if (grantId) logFilters.set('grantId', grantId);

  const usage = useApi<DashboardUsage>(usagePath);
  const firstName = me.name.split(' ')[0];
  const nInst = installs.data?.length ?? 0;
  const nGrants = grants.data?.filter((g) => !g.revokedAt).length ?? 0;
  const ready = installs.data && grants.data;
  const hasFilters = preset !== '7' || Boolean(installationId) || Boolean(grantId);

  function clearFilters() {
    setPreset('7');
    setFrom(isoDaysAgo(7));
    setTo(isoDaysAgo(0));
    setInstallationId('');
    setGrantId('');
  }

  return (
    <>
      <PageHeader title={`Olá, ${firstName}`} description="Atividade do seu hub, chamadas por credencial e conexão rápida com seus agentes." />

      {me.role === 'admin' && !me.mfaEnabled && (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-4 py-3 text-[13px] text-[var(--warning)]">
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">Administradores precisam do MFA ativo para abrir o painel admin.</span>
          <Link href="/settings#mfa" className="font-medium underline underline-offset-2">
            Ativar MFA
          </Link>
        </div>
      )}

      {ready && (nInst === 0 || nGrants === 0) && <OnboardingStrip installs={nInst} grants={nGrants} />}

      {/* Barra de filtros do Dashboard */}
      <section aria-label="Filtros do painel" className="mb-5 flex flex-wrap items-center gap-2">
        <div
          role="group"
          aria-label="Período"
          className="inline-flex rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] p-0.5"
        >
          {(
            [
              ['1', '24 h'],
              ['7', '7 dias'],
              ['30', '30 dias'],
              ['custom', 'Personalizado'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              aria-pressed={preset === val}
              onClick={() => setPreset(val)}
              className={cn(
                'h-7 cursor-pointer rounded-[6px] px-2.5 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]',
                preset === val
                  ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                  : 'text-[var(--muted)] hover:text-[var(--title)]',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {preset === 'custom' && (
          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label="Data inicial"
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
              className={selectCls}
            />
            <span className="text-[12px] text-[var(--muted)]">até</span>
            <input
              type="date"
              aria-label="Data final"
              value={to}
              min={from}
              max={isoDaysAgo(0)}
              onChange={(e) => setTo(e.target.value)}
              className={selectCls}
            />
          </div>
        )}

        <SearchSelect
          aria-label="Filtrar por conector"
          className={selectCls}
          value={installationId}
          onValueChange={setInstallationId}
        >
          <option value="">Todos os conectores</option>
          {(installs.data ?? []).map((i) => (
            <option key={i.id} value={i.id}>
              {i.name}
            </option>
          ))}
        </SearchSelect>

        <SearchSelect
          aria-label="Filtrar por credencial"
          className={selectCls}
          value={grantId}
          onValueChange={setGrantId}
        >
          <option value="">Todas as credenciais</option>
          {(grants.data ?? []).map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
              {g.revokedAt ? ' (revogada)' : ''}
            </option>
          ))}
        </SearchSelect>

        {hasFilters && (
          <Button variant="ghost" size="sm" onClick={clearFilters}>
            <X className="h-3.5 w-3.5" /> Limpar
          </Button>
        )}
      </section>

      {usage.error && <ErrorState message={usage.error} onRetry={usage.reload} />}

      {usage.loading && !usage.data && (
        <div className="space-y-6">
          <Skeleton className="h-24 w-full" />
          <div className="grid gap-6 lg:grid-cols-2">
            <Skeleton className="h-56 w-full" />
            <Skeleton className="h-56 w-full" />
          </div>
        </div>
      )}

      {usage.data && (
        <div className="space-y-8">
          {/* Barra única de KPIs (incluindo tokens integrados) */}
          <KpiStrip
            items={[
              {
                label: 'Chamadas no período',
                value: nf.format(usage.data.totals.calls),
                hint: `${usage.data.from} → ${usage.data.to}`,
              },
              {
                label: 'Tokens movimentados',
                value: cf.format(usage.data.totals.totalTokens),
                hint: `Acumulado da conta: ${nf.format(BigInt(usage.data.totals.accountTotalTokens))}`,
              },
              {
                label: 'Taxa de sucesso',
                value: usage.data.totals.calls
                  ? `${Math.round((1 - usage.data.totals.errorRate) * 100)}%`
                  : '—',
                hint: `${nf.format(usage.data.totals.errors)} erro${usage.data.totals.errors === 1 ? '' : 's'}`,
                tone: usage.data.totals.errorRate > 0.1 ? 'danger' : 'positive',
              },
              {
                label: 'Latência mediana (p50)',
                value: usage.data.totals.calls ? `${nf.format(usage.data.totals.p50Ms)} ms` : '—',
                hint: usage.data.totals.calls ? `p95: ${nf.format(usage.data.totals.p95Ms)} ms` : 'Sem chamadas ainda',
              },
            ]}
          />

          {/* Dois gráficos lado a lado em seção plana */}
          <section className="grid gap-8 border-b border-[var(--border)] pb-8 lg:grid-cols-2 lg:gap-0 lg:divide-x lg:divide-[var(--border)]">
            <div className="min-w-0 lg:pr-8">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-[var(--title)]">Chamadas totais por dia</h2>
                  <p className="text-[12.5px] text-[var(--muted)]">Volume diário de execuções e erros no período selecionado.</p>
                </div>
                <Link href={logFilters.size ? `/logs?${logFilters}` : "/logs"} className="shrink-0 text-[12px] font-medium text-[var(--accent)] hover:underline">
                  Histórico de 30 dias
                </Link>
              </div>
              <DailyCallsChart data={usage.data.byDay} />
            </div>

            <div className="min-w-0 lg:pl-8">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-[var(--title)]">Chamadas por credencial</h2>
                  <p className="text-[12.5px] text-[var(--muted)]">Distribuição por chave/OAuth. Clique em uma barra para filtrar.</p>
                </div>
                <Link href="/credentials" className="shrink-0 text-[12px] font-medium text-[var(--accent)] hover:underline">
                  Credenciais
                </Link>
              </div>
              <CallsByGrantChart
                data={usage.data.byGrant}
                selectedGrantId={grantId}
                onSelectGrant={(next) => setGrantId(next)}
              />
            </div>
          </section>
        </div>
      )}

      {/* Seção Conecte seu agente com botões coloridos e logos oficiais */}
      <section id="conectar" className="mt-8">
        <div className="mb-4">
          <h2 className="text-[15px] font-semibold text-[var(--title)]">Conecte seu agente</h2>
          <p className="mt-0.5 text-[12.5px] text-[var(--muted)]">
            Escolha a plataforma para abrir o instalador direto ou copiar a configuração pronta.
          </p>
        </div>
        <PlatformConnect popover />
      </section>
    </>
  );
}
