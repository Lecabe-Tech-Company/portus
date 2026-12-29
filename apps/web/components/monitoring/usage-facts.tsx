import Link from 'next/link';
import type { ReactNode } from 'react';
import { formatDuration, formatNumber, formatPercent, plural } from './format';
import type { TokenStats } from './types';
import type { UsageData } from './use-usage';

/** As leituras que não cabem no mapa: erro, tempo, tamanho médio, descoberta e saúde dos conectores. */
export function UsageFacts({ tokens, usage, installations = {} }: { tokens: TokenStats } & Pick<UsageData, 'usage' | 'installations'>) {
  const { totals, discovery, execution } = tokens;
  const rate = totals.calls ? totals.errors / totals.calls : 0;
  const connected = Object.values(installations).reduce((sum, count) => sum + (count ?? 0), 0);
  const attention = (installations.error ?? 0) + (installations.needs_auth ?? 0);
  const facts: { label: string; value: string; hint: ReactNode; danger?: boolean }[] = [
    { label: 'Com erro', value: formatPercent(rate), hint: plural(totals.errors, 'chamada', 'chamadas'), danger: rate > 0.05 },
    usage
      ? { label: 'Metade responde em até', value: formatDuration(usage.totals.p50Ms), hint: `95% em até ${formatDuration(usage.totals.p95Ms)}` }
      : { label: 'Tempo médio', value: formatDuration(totals.avgMs), hint: 'por chamada' },
    { label: 'Tokens por chamada', value: formatNumber(totals.avgTotal), hint: `${formatNumber(totals.avgIn)} entrada, ${formatNumber(totals.avgOut)} saída` },
    { label: 'Saída por execução', value: formatNumber(execution.avgOut), hint: `95% até ${formatNumber(execution.p95Out)} tokens` },
    { label: 'Saída por descoberta', value: formatNumber(discovery.avgOut), hint: plural(discovery.calls, 'consulta ao catálogo', 'consultas ao catálogo') },
    {
      label: 'Conectores no ar', value: `${formatNumber(installations.ok ?? 0)} de ${formatNumber(connected)}`,
      hint: attention ? <Link href="/installations" className="text-[var(--accent-strong)] hover:underline">{attention === 1 ? '1 precisa' : `${attention} precisam`} de atenção</Link> : 'nenhum com falha agora',
    },
  ];
  return (
    <dl className="grid shrink-0 grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 xl:grid-cols-6">
      {facts.map((fact) => (
        <div key={fact.label} className="min-w-0 border-t border-[var(--border-field)] pt-2">
          <dt className="text-[13px] text-[var(--muted)]">{fact.label}</dt>
          <dd className={`display text-[20px] leading-7 tabular-nums ${fact.danger ? 'text-[var(--danger)]' : 'text-[var(--title)]'}`}>{fact.value}</dd>
          <dd className="text-[12px] leading-4 text-[var(--muted)]">{fact.hint}</dd>
        </div>
      ))}
    </dl>
  );
}
