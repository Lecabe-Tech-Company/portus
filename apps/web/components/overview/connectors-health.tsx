import Link from 'next/link';
import { formatPercent } from '@/components/connector/format';
import { ConnectorLogo } from '@/components/connector-logo';
import { isUrgent, type InstalledConnector } from '@/components/connectors/use-connectors';
import { SmallLogo } from '@/components/small-logo';
import { InstallationStatusBadge } from '@/components/status';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import type { OverviewUsage } from './types';

const URGENT_SHOWN = 2;
const HEALTHY_SHOWN = 5;

const logoOf = ({ installation, name }: InstalledConnector) => ({ name, logoUrl: installation.logoUrl, transport: installation.transport });

/** Quem falha ganha espaço e o botão que resolve; quem está bem cabe numa linha. */
export function ConnectorsHealth({ connectors, usage }: { connectors: InstalledConnector[]; usage: OverviewUsage }) {
  const bySlug = new Map(usage.byMcp.map((row) => [row.mcp, row]));
  const urgent = connectors.filter(isUrgent);
  const healthy = connectors.filter((item) => item.health.tone === 'positive');
  const more = connectors.length - Math.min(urgent.length, URGENT_SHOWN) - Math.min(healthy.length, HEALTHY_SHOWN);
  return (
    <section aria-labelledby="health" className="shrink-0">
      <div className="mb-2 flex items-center justify-between gap-4">
        <h2 id="health" className="text-[16px] leading-6 text-[var(--title)]">Saúde dos conectores</h2>
        <Link href="/installations" className="text-[13px] font-[475] text-[var(--accent-strong)] underline-offset-4 hover:underline">{more > 0 ? `Ver os ${connectors.length}` : 'Ver conectores'}</Link>
      </div>
      {urgent.length > 0 && (
        <ul className="mb-3 grid gap-4 lg:grid-cols-2">
          {urgent.slice(0, URGENT_SHOWN).map((item) => <li key={item.key} className={cn('min-w-0', urgent.length === 1 && 'lg:col-span-2')}><UrgentConnector item={item} /></li>)}
        </ul>
      )}
      {healthy.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] leading-6">
          <p className="text-[var(--muted)]">Sem falha, por taxa de sucesso:</p>
          {healthy.slice(0, HEALTHY_SHOWN).map((item) => {
            const row = bySlug.get(item.installation.slug);
            return (
              <Link key={item.key} href={`/installations/${item.installation.id}`} className="inline-flex min-w-0 items-center gap-2 text-[var(--title)] underline-offset-4 hover:underline">
                <SmallLogo item={logoOf(item)} />
                <span className="truncate">{item.name}</span>
                <span className="tabular-nums text-[var(--muted)]">{row ? formatPercent(row.calls - row.errors, row.calls) : 'sem uso'}</span>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}

function UrgentConnector({ item }: { item: InstalledConnector }) {
  const { health, installation, name } = item;
  const danger = health.tone === 'danger';
  return (
    <article className={cn('flex h-full flex-wrap items-center gap-x-4 gap-y-2 rounded-[var(--radius-card)] border px-4 py-2', danger ? 'border-[var(--danger-border)] bg-[var(--danger-soft)]' : 'border-[var(--warning-border)] bg-[var(--warning-soft)]')}>
      <ConnectorLogo {...logoOf(item)} className="size-10 max-sm:hidden [&_svg]:size-5" />
      <div className="min-w-0 flex-[1_1_200px]">
        <h3 className="text-[14px] font-semibold leading-6 text-[var(--title)] [overflow-wrap:anywhere]">{name}</h3>
        <p className="line-clamp-2 text-[13px] leading-5 text-[var(--text)] [overflow-wrap:anywhere]" title={health.why}>{health.why}</p>
      </div>
      <div className="flex flex-col items-end gap-1 max-sm:w-full max-sm:flex-row max-sm:items-center max-sm:justify-between">
        <InstallationStatusBadge status={health.status} />
        <Button variant="outline" asChild><Link href={health.action?.href ?? `/installations/${installation.id}`} aria-label={`${health.action?.label ?? 'Abrir'}: ${name}`}>{health.action?.label ?? 'Abrir'}</Link></Button>
      </div>
    </article>
  );
}

export function HealthSkeleton() {
  return (
    <div aria-hidden="true" className="shrink-0">
      <Skeleton className="mb-3 h-5 w-52" />
      <div className="mb-3 grid gap-4 lg:grid-cols-2"><Skeleton className="h-20 rounded-[var(--radius-card)]" /><Skeleton className="h-20 rounded-[var(--radius-card)]" /></div>
      <Skeleton className="h-5 w-[480px] max-w-full" />
    </div>
  );
}
