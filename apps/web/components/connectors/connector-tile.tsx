'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ImagePlus, MoreHorizontal, Plus, Trash2, Wrench } from 'lucide-react';
import { formatInteger, plural, toolsLabel } from '@/components/connector/format';
import { ConnectorLogo } from '@/components/connector-logo';
import { InstallationStatusBadge } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { Template, Transport } from '@/lib/types';
import { cn } from '@/lib/utils';
import type { TileSize } from './mosaic-layout';
import { NO_CATEGORY, sourceOf, type AvailableConnector, type ConnectorItem, type InstalledConnector } from './use-connectors';

const SPAN: Record<TileSize, string> = {
  full: 'sm:col-span-2 xl:col-span-4',
  large: 'sm:col-span-2 sm:row-span-2',
  wide: 'sm:col-span-2',
  small: '',
};
export const tileSpan = (size: TileSize) => SPAN[size];
export const TILE = 'flex h-full w-full min-w-0 flex-col gap-2 rounded-[var(--radius-tile)] p-4';

/** Sem categoria, a peça diz de onde o conector vem. O filtro continua com "Sem categoria". */
const ORIGIN: Record<Transport, string> = { http: 'Servidor remoto', sse: 'Servidor remoto', stdio: 'Pacote no Plugway', builtin: 'Nativo do Plugway' };
const kindText = (category: string, transport: Transport) => (category === NO_CATEGORY ? ORIGIN[transport] : category);

const LINES = 3;
const LOGO = 'size-10 rounded-[var(--radius-control)] [&_svg]:size-5';

/** O que quem administra o catálogo pode fazer com um item, a partir da própria peça. */
export interface CatalogActions {
  canManage: boolean;
  deletingId: string | null;
  onLogo: (template: Template) => void;
  onDelete: (template: Template) => void;
}

export function ConnectorTile({ item, size, actions }: { item: ConnectorItem; size: TileSize; actions: CatalogActions }) {
  return item.kind === 'installed'
    ? <InstalledTile item={item} size={size} actions={actions} />
    : <AvailableTile item={item} size={size} actions={actions} />;
}

function InstalledTile({ item, size, actions }: { item: InstalledConnector; size: TileSize; actions: CatalogActions }) {
  const { installation, health, template } = item;
  const href = `/installations/${installation.id}`;
  const urgent = health.tone === 'danger' || health.tone === 'warning';
  const strong = size === 'large' && !urgent;
  const text = health.why ?? template?.description ?? hostOf(installation.url) ?? 'Conector próprio.';
  return (
    <article className={cn(TILE, urgent ? (health.tone === 'danger' ? 'bg-[var(--danger-soft)]' : 'bg-[var(--warning-soft)]') : strong ? 'ink' : 'bg-[var(--tile)]')}>
      <TileHead name={item.name} category={kindText(item.category, installation.transport)} href={href} strong={strong}
        logo={<ConnectorLogo logoUrl={installation.logoUrl ?? installation.template?.logoUrl} name={item.name} transport={installation.transport} className={cn(LOGO, !installation.logoUrl && 'bg-[var(--logo-tile)] text-[#22211F]')} />}
        aside={<InstallationStatusBadge status={health.status} compact={health.tone === 'positive'} className={strong ? 'text-[var(--lichen)]' : undefined} />} />
      <p className={cn('text-[13px] leading-5 [overflow-wrap:anywhere]', size === 'large' ? 'line-clamp-4' : 'line-clamp-2', !strong && 'text-[var(--text)]')} title={text}>{text}</p>
      {size === 'large' && item.calls > 0 && (
        <BigNumber value={item.calls} label={plural(item.calls, 'chamada', 'chamadas').replace(/^\S+ /, '') + ' nos últimos 7 dias'} strong={strong}
          rows={item.topTools.slice(0, LINES).map((row) => ({ name: row.tool, value: formatInteger(row.calls), mono: true }))} />
      )}
      <TileFoot>
        <Badge variant="highlight" className="h-5 gap-1 text-[13px] font-[475]"><Wrench className="size-3.5" aria-hidden="true" />{toolsLabel(installation.toolCount)}</Badge>
        <span className="ml-auto flex items-center gap-1">
          <TileMenu item={item} actions={actions} className={strong ? 'text-[#F4F1EC] hover:bg-white/10 hover:text-[#F4F1EC]' : undefined} />
          <Button asChild variant="outline" className={strong ? 'bg-transparent text-[#F4F1EC] hover:bg-white/10' : undefined}>
            <Link href={health.action?.href ?? href} aria-label={`${health.action?.label ?? 'Abrir'} ${item.name}`}>{health.action?.label ?? 'Abrir'}</Link>
          </Button>
        </span>
      </TileFoot>
    </article>
  );
}

function AvailableTile({ item, size, actions }: { item: AvailableConnector; size: TileSize; actions: CatalogActions }) {
  const { template } = item;
  const href = `/installations/new?template=${template.id}`;
  return (
    <article className={cn(TILE, 'border border-dashed border-[var(--border-strong)] bg-[var(--background)] p-[15px]')}>
      <TileHead name={item.name} category={kindText(item.category, template.transport)} href={href}
        logo={<ConnectorLogo logoUrl={template.logoUrl} name={item.name} transport={template.transport} className={LOGO} />} />
      <p className={cn('text-[13px] leading-5 text-[var(--text)] [overflow-wrap:anywhere]', size === 'large' ? 'line-clamp-4' : 'line-clamp-2')} title={template.description}>{template.description || 'Sem descrição.'}</p>
      {size === 'large' && (
        <BigNumber value={template.installCount} label={template.installCount === 1 ? 'conta já instalou' : 'contas já instalaram'}
          rows={[
            { name: 'Como entra', value: accessText(template) },
            { name: 'Onde roda', value: template.transport === 'stdio' ? 'No Plugway' : template.transport === 'builtin' ? 'Nativo do Plugway' : 'No servidor do provedor' },
          ]} />
      )}
      <TileFoot>
        <span className="text-[12px] text-[var(--muted)]">{sourceOf(template)}</span>
        <span className="ml-auto flex items-center gap-1">
          <TileMenu item={item} actions={actions} />
          <Button asChild variant="outline"><Link href={href} aria-label={`Instalar ${item.name}`}>Instalar</Link></Button>
        </span>
      </TileFoot>
    </article>
  );
}

function TileHead({ logo, name, category, href, aside, strong }: { logo: ReactNode; name: string; category: string; href: string; aside?: ReactNode; strong?: boolean }) {
  return (
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
      {logo}
      <div className="min-w-0 flex-[1_1_9rem]">
        <h3 className={cn('display text-[16px] leading-6 [overflow-wrap:anywhere]', !strong && 'text-[var(--title)]')}><Link href={href} className="line-clamp-2 underline-offset-4 hover:underline">{name}</Link></h3>
        <p className={cn('truncate text-[12px] leading-4', strong ? 'opacity-70' : 'text-[var(--muted)]')} title={category}>{category}</p>
      </div>
      {aside}
    </div>
  );
}

const TileFoot = ({ children }: { children: ReactNode }) => <div className="mt-auto flex flex-wrap items-end gap-2 pt-2">{children}</div>;

/** Na peça grande cabe o número que explica por que ela é grande. */
function BigNumber({ value, label, rows, strong }: { value: number; label: string; rows: { name: string; value: string; mono?: boolean }[]; strong?: boolean }) {
  return (
    <div className="my-auto py-2 max-sm:hidden">
      <p className={cn('display text-[56px] leading-[56px] tabular-nums', strong ? 'text-[var(--copper)]' : 'text-[var(--title)]')}>{formatInteger(value)}</p>
      <p className={cn('text-[12px] leading-4', strong ? 'opacity-70' : 'text-[var(--muted)]')}>{label}</p>
      {rows.length > 0 && (
        <dl className="mt-4 text-[13px] leading-8">
          {rows.map((row) => (
            <div key={row.name} className={cn('flex justify-between gap-4 border-t', strong ? 'border-white/20' : 'border-[var(--border-field)]')}>
              <dt className={cn('min-w-0 truncate', row.mono && 'font-mono text-[12px]')} title={row.name}>{row.name}</dt>
              <dd className="shrink-0 tabular-nums">{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** Ações raras ficam no menu: outra conta do mesmo conector e, para quem administra, o item do catálogo. */
function TileMenu({ item, actions, className }: { item: ConnectorItem; actions: CatalogActions; className?: string }) {
  const { template } = item;
  if (!template) return null;
  const again = item.kind === 'installed' && template.transport !== 'builtin';
  const canLogo = actions.canManage && !template.official;
  const canDelete = canLogo && template.transport !== 'builtin';
  if (!again && !canLogo) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton aria-label={`Mais ações de ${item.name}`} className={className} loading={actions.deletingId === template.id}><MoreHorizontal aria-hidden="true" /></IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {again && <DropdownMenuItem asChild><Link href={`/installations/new?template=${template.id}`}><Plus aria-hidden="true" /> Conectar outra conta</Link></DropdownMenuItem>}
        {canLogo && <DropdownMenuItem onSelect={() => actions.onLogo(template)}><ImagePlus aria-hidden="true" /> Alterar logo no catálogo</DropdownMenuItem>}
        {canDelete && <DropdownMenuItem destructive onSelect={() => actions.onDelete(template)}><Trash2 aria-hidden="true" /> Excluir do catálogo</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function accessText({ upstreamAuth, configSchema }: Template) {
  if (upstreamAuth === 'oauth') return 'Com a sua conta';
  const fields = configSchema.filter((field) => field.required).length;
  return fields ? plural(fields, 'campo para preencher', 'campos para preencher') : 'Sem credencial';
}

function hostOf(url: string | null) {
  if (!url) return undefined;
  try { return `Servidor em ${new URL(url).host}.`; } catch { return undefined; }
}
