'use client';

import { memo } from 'react';
import { motion } from 'motion/react';
import { Breakable } from '@/components/breakable';
import { ConnectorLogo } from '@/components/connector-logo';
import { Button } from '@/components/ui/button';
import { LoadMore } from '@/components/ui/load-more';
import { formatDate, relativeTime } from '@/lib/hooks';
import type { CallLog } from '@/lib/types';
import { useInfinite } from '@/lib/use-infinite';
import { cn } from '@/lib/utils';
import { CallResult } from './call-result';
import { callTokens, connectorName, formatDuration, type ConnectorIndex } from './format';

const head = 'sticky top-0 z-[1] h-8 whitespace-nowrap bg-[var(--background)] pr-4 text-left text-[13px] font-[475] text-[var(--muted)]';
const cell = 'h-9 border-t border-[var(--border)] pr-4 max-lg:h-11';
/** Colunas que só cabem no computador; no celular elas estão no detalhe. */
const wide = 'max-lg:hidden';

const Row = memo(function Row({ call, name, logoUrl, transport, slowest, marked, onOpen, onHover }: {
  call: CallLog;
  name: string;
  logoUrl?: string | null;
  transport?: string;
  slowest: number;
  marked: boolean;
  onOpen: (id: string) => void;
  onHover: (id: string) => void;
}) {
  // Mesma escala logarítmica do gráfico, para a barra e o ponto contarem a mesma coisa.
  const share = (100 * (Math.log10(Math.max(10, call.durationMs)) - 1)) / (Math.log10(slowest) - 1);
  return (
    <tr onClick={() => onOpen(call.id)} onMouseEnter={() => onHover(call.id)} onMouseLeave={() => onHover('')}
      className={cn('cursor-pointer text-[13px] text-[var(--title)] hover:bg-[var(--surface-hover)]', marked && 'bg-[var(--surface-hover)]')}>
      <td className={cn(cell, 'w-10 pl-0')}><CallResult status={call.status} iconOnly /></td>
      <td className={cn(cell, 'min-w-0 max-lg:w-full')}>
        <button type="button" onClick={(event) => { event.stopPropagation(); onOpen(call.id); }} className="min-h-0! text-left font-mono text-[12.5px] leading-4 [overflow-wrap:anywhere] lg:line-clamp-1"><Breakable text={call.tool} /></button>
      </td>
      <td className={cn(cell, wide)}>
        <span className="flex min-w-0 items-center gap-2">
          <ConnectorLogo name={name} logoUrl={logoUrl} transport={transport} className="size-6 rounded-md p-0.5 [&_svg]:size-3.5" />
          <span className="max-w-[24ch] truncate">{name}</span>
        </span>
      </td>
      <td className={cn(cell, wide)}><span className="block max-w-[24ch] truncate">{call.grantName ?? 'Sem conexão'}</span></td>
      <td className={cell}>
        <span className="flex items-center gap-2 whitespace-nowrap tabular-nums">
          <span aria-hidden="true" className={cn('h-1 w-[72px] shrink-0 overflow-hidden rounded-full bg-[var(--chart-grid)]', wide)}>
            <span className={cn('block h-full', call.status === 'ok' ? 'bg-[var(--chart-success)]' : 'bg-[var(--chart-error)]')} style={{ width: `${share}%` }} />
          </span>
          {formatDuration(call.durationMs)}
        </span>
      </td>
      <td className={cn(cell, wide, 'text-right tabular-nums')}>{callTokens(call)}</td>
      <td className={cn(cell, 'whitespace-nowrap pr-2 text-right text-[var(--muted)]')}><time dateTime={call.createdAt} title={formatDate(call.createdAt)}>{relativeTime(call.createdAt)}</time></td>
    </tr>
  );
});

export function CallTable({ calls, connectors, resetKey, hovered, onHover, onOpen, older }: {
  calls: CallLog[];
  connectors: ConnectorIndex;
  /** Muda com os filtros: a lista volta ao começo. */
  resetKey: string;
  hovered: string;
  onHover: (id: string) => void;
  onOpen: (id: string) => void;
  /** Presente quando o servidor ainda tem chamadas mais antigas no período. */
  older?: { load: () => void; busy: boolean };
}) {
  const { visible, hasMore, showMore, endRef } = useInfinite(calls, { size: 40, resetKey });
  const slowest = calls.reduce((max, call) => Math.max(max, call.durationMs), 12_000);
  return (
    <div className="scroll-pt-8 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:pb-6 lg:[mask-image:linear-gradient(to_bottom,#000_calc(100%-24px),transparent)] lg:[scrollbar-width:thin]">
      <table className="w-full border-separate border-spacing-0" aria-label="Chamadas">
        <thead>
          <tr>
            <th scope="col" className={head}><span className="sr-only">Resultado</span></th>
            <th scope="col" className={head}>Ferramenta</th>
            <th scope="col" className={cn(head, wide)}>Conector</th>
            <th scope="col" className={cn(head, wide)}>Conexão</th>
            <th scope="col" className={head}>Duração</th>
            <th scope="col" className={cn(head, wide, 'text-right')}>Tokens</th>
            <th scope="col" className={cn(head, 'pr-2 text-right')}>Quando</th>
          </tr>
        </thead>
        <motion.tbody key={resetKey} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }}>
          {visible.map((call) => {
            const connector = connectors.get(call.mcp);
            return (
              <Row key={call.id} call={call} name={connectorName(call.mcp, connectors)} logoUrl={connector?.logoUrl ?? connector?.template?.logoUrl} transport={connector?.transport}
                slowest={slowest} marked={hovered === call.id} onOpen={onOpen} onHover={onHover} />
            );
          })}
        </motion.tbody>
      </table>
      {hasMore && <LoadMore ref={endRef} onClick={showMore} />}
      {!hasMore && older && (
        <div className="grid justify-items-center py-3">
          <Button type="button" variant="secondary" loading={older.busy} onClick={older.load}>Carregar chamadas mais antigas</Button>
        </div>
      )}
    </div>
  );
}
