import { ChevronRight, Trash2 } from 'lucide-react';
import { motion } from 'motion/react';
import { IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import type { RestEndpointSummary } from '@/lib/types';
import { cn } from '@/lib/utils';
import { awningStyle } from './awning';
import { plural, type ApiInstance, type StreetRow } from './model';
import styles from './street.module.css';
import type { EndpointActions } from './use-endpoint-actions';
import type { UsageMap } from './use-rest-apis';

export type StreetMode = 'usage' | 'state';

export interface StreetContext {
  mode: StreetMode;
  /** Muitas instâncias: colunas estreitas, então o método desce para a linha do caminho. */
  crowded: boolean;
  instances: ApiInstance[];
  usage: UsageMap;
  /** Maior número de chamadas entre todas as barras: a escala é a mesma em toda a rua. */
  peak: number;
  actions: EndpointActions;
  onOpen: (instance: ApiInstance, endpoint: RestEndpointSummary) => void;
}

/** Diz que o clique abre algo, sem depender de passar o mouse. */
const OpenMark = () => <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-[var(--muted)] transition-transform group-hover:translate-x-0.5" />;

function UsageCell({ context, instance, endpoint }: { context: StreetContext; instance: ApiInstance; endpoint: RestEndpointSummary }) {
  const calls = context.usage.get(endpoint.slug)?.calls ?? 0;
  const value = calls ? calls.toLocaleString('pt-BR') : endpoint.enabled ? 'sem uso' : 'rascunho';
  return (
    <button type="button" onClick={() => context.onOpen(instance, endpoint)} style={awningStyle(instance.color)}
      aria-label={`${endpoint.name} em ${instance.label}: ${calls ? plural(calls, 'chamada', 'chamadas') : value}`}
      className={cn(styles.cell, 'group -ml-2 flex h-10 w-[calc(100%+8px)] min-w-0 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] pl-2 text-[13px]')}>
      <span className="min-w-0 flex-1">
        <motion.span className={styles.bar} initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1] }}
          style={{ width: `${(100 * calls) / context.peak}%`, transformOrigin: 'left' }} />
      </span>
      <span className={cn('tabular shrink-0 text-right', calls ? 'min-w-10 text-[var(--title)]' : 'text-[var(--muted)]')}>{value}</span>
      <OpenMark />
    </button>
  );
}

function StateCell({ context, instance, endpoint }: { context: StreetContext; instance: ApiInstance; endpoint: RestEndpointSummary }) {
  const { actions, crowded } = context;
  return (
    <span className={cn(styles.cell, 'flex min-h-10 min-w-0 items-center', crowded ? 'gap-1' : 'gap-3')}>
      <Switch checked={endpoint.enabled} disabled={actions.busy.has(endpoint.id)} onCheckedChange={(on) => void actions.setEnabled([endpoint], on)}
        aria-label={`${endpoint.enabled ? 'Desativar' : 'Ativar'} ${endpoint.name} em ${instance.label}`} />
      <button type="button" onClick={() => context.onOpen(instance, endpoint)} aria-label={`Abrir ${endpoint.name} em ${instance.label}`}
        className="group flex min-h-8 min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 rounded-[var(--radius-control)] pl-2 text-left text-[13px] text-[var(--muted)] hover:text-[var(--title)]">
        {endpoint.enabled ? 'Ativo' : 'Rascunho'}
        <OpenMark />
      </button>
    </span>
  );
}

/**
 * Nome da operação. O clique vale na linha inteira e abre as opções na primeira instância à vista que tem o endpoint;
 * a barra de cada instância abre direto na dela.
 */
function RowName({ row, context }: { row: StreetRow; context: StreetContext }) {
  const instance = context.instances.find(({ id }) => row.cells.has(id));
  const text = (
    <>
      <span className="line-clamp-2 text-[14px] font-[475] leading-5 text-[var(--title)] [overflow-wrap:anywhere]">{row.name}</span>
      <span className="block truncate font-mono text-[11px] leading-4 text-[var(--muted)]" title={row.path}>{context.crowded && `${row.method} `}{row.path}</span>
    </>
  );
  if (!instance) return <span className="min-w-0 flex-1">{text}</span>;
  return (
    <button type="button" onClick={() => context.onOpen(instance, row.cells.get(instance.id)!)} aria-label={`Opções de ${row.name}`}
      className={cn(styles.open, 'min-w-0 flex-1 cursor-pointer rounded-[var(--radius-control)] text-left')}>{text}</button>
  );
}

/** Uma operação da API, com uma casa por instância. */
export function EndpointRow({ row, context, selected, onSelect }: { row: StreetRow; context: StreetContext; selected: boolean; onSelect?: (on: boolean) => void }) {
  const Cell = context.mode === 'usage' ? UsageCell : StateCell;
  return (
    <motion.div role="row" exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className={cn(styles.row, row.cells.size > 0 && styles.clickable)}>
      <div role="rowheader" className="flex min-w-0 items-center gap-2">
        {onSelect && <Checkbox className={styles.cell} aria-label={`Escolher ${row.name}`} checked={selected} onCheckedChange={(value) => onSelect(value === true)} />}
        {!context.crowded && <span className="w-12 shrink-0 font-mono text-[12px] text-[var(--muted)]">{row.method}</span>}
        <RowName row={row} context={context} />
      </div>
      {context.instances.map((instance) => {
        const endpoint = row.cells.get(instance.id);
        return (
          <div role="cell" key={instance.id} className="min-w-0">
            {endpoint ? <Cell context={context} instance={instance} endpoint={endpoint} /> : <span className="text-[13px] text-[var(--muted)]">não existe aqui</span>}
          </div>
        );
      })}
    </motion.div>
  );
}

/**
 * Faixa que age sobre várias linhas: todos os endpoints, uma categoria ou os escolhidos.
 * Em cada instância, uma chave para o grupo inteiro; com escolha feita, também a exclusão.
 */
export function BandRow({ label, rows, context, leading, removable }: {
  label: React.ReactNode;
  rows: StreetRow[];
  context: StreetContext;
  leading?: React.ReactNode;
  removable?: boolean;
}) {
  const { actions, crowded, instances, mode, usage } = context;
  return (
    <div role="row" className={cn(styles.row, styles.band)}>
      <div role="rowheader" className="flex min-w-0 items-center gap-2 text-[13px] font-semibold text-[var(--title)]">{leading}{label}</div>
      {instances.map((instance) => {
        const targets = rows.flatMap((row) => row.cells.get(instance.id) ?? []);
        if (mode === 'usage') {
          const calls = targets.reduce((sum, endpoint) => sum + (usage.get(endpoint.slug)?.calls ?? 0), 0);
          return <div role="cell" key={instance.id} className="tabular pr-2 text-right text-[13px] text-[var(--muted)]">{calls ? calls.toLocaleString('pt-BR') : ''}</div>;
        }
        const active = targets.filter((endpoint) => endpoint.enabled).length;
        const busy = targets.some((endpoint) => actions.busy.has(endpoint.id));
        return (
          <div role="cell" key={instance.id} className={cn('flex min-h-10 min-w-0 items-center', crowded ? 'gap-1' : 'gap-3')}>
            {targets.length > 0 && (
              <>
                <Switch checked={active === targets.length ? true : active ? 'mixed' : false} disabled={busy} onCheckedChange={(on) => void actions.setEnabled(targets, on)}
                  aria-label={`${plural(targets.length, 'endpoint', 'endpoints')} em ${instance.label}, ${active} ativos`} />
                <span className={cn('tabular min-w-0 flex-1 whitespace-nowrap text-[var(--muted)]', crowded ? 'pl-1 text-[12px]' : 'px-2 text-[13px]')}>{active} de {targets.length}</span>
                {removable && (
                  <IconButton variant="ghost" size="sm" disabled={busy} className="text-[var(--danger)] max-lg:size-10" aria-label={`Excluir ${plural(targets.length, 'escolhido', 'escolhidos')} de ${instance.label}`}
                    onClick={() => void actions.remove(targets, instance.label)}><Trash2 aria-hidden="true" /></IconButton>
                )}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

