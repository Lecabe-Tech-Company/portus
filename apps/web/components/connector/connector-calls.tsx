'use client';

import { Activity } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { CallStatusBadge } from '@/components/status';
import { LoadMore } from '@/components/ui/load-more';
import { SkeletonRows } from '@/components/ui/skeleton';
import { formatDate, relativeTime } from '@/lib/hooks';
import { useEndReached } from '@/lib/use-infinite';
import { formatDuration } from './format';
import { useConnectorCalls } from './use-connector-calls';

export type CallView = 'all' | 'failed';

const TH = 'h-8 pr-4 text-left font-[475] text-[var(--muted)]';
const TD = 'border-t border-[var(--border)] py-2 pr-4 align-middle';

/** Últimas chamadas do conector. O filtro de erros continua buscando páginas até encher a lista. */
export function ConnectorCallsTab({ installationId, view }: { installationId: string; view: CallView }) {
  const { items, error, hasMore, loadMore, retry } = useConnectorCalls(installationId);
  const endRef = useEndReached<HTMLDivElement>(hasMore && !error ? loadMore : null);

  if (error && !items) return <ErrorState message={error} onRetry={retry} />;
  if (!items) return <SkeletonRows count={8} rowHeight={40} />;
  const rows = view === 'failed' ? items.filter((call) => call.status !== 'ok') : items;
  if (!rows.length && !hasMore) {
    return view === 'failed' && items.length ? (
      <EmptyState icon={Activity} title="Nenhum erro" description="As chamadas guardadas deste conector deram certo." />
    ) : (
      <EmptyState icon={Activity} title="Nenhuma chamada ainda" description="Quando um agente usar uma ferramenta deste conector, a chamada aparece aqui com duração e resultado." />
    );
  }

  return (
    <div className="min-h-0 flex-1 lg:overflow-y-auto lg:[scrollbar-width:thin]" tabIndex={0} role="region" aria-label="Últimas chamadas">
      <table className="w-full border-collapse text-[13px] leading-5">
        <thead className="z-[1] bg-[var(--background)] max-sm:sr-only sm:sticky sm:top-0">
          <tr>
            <th scope="col" className={TH}>Quando</th>
            <th scope="col" className={TH}>Ferramenta</th>
            <th scope="col" className={TH}>Conexão</th>
            <th scope="col" className={`${TH} text-right sm:pr-8`}>Duração</th>
            <th scope="col" className={TH}>Resultado</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((call) => (
            <tr key={call.id} className="text-[var(--title)]">
              <td className={`${TD} whitespace-nowrap max-sm:hidden`} title={formatDate(call.createdAt)}>{relativeTime(call.createdAt)}</td>
              <td className={`${TD} [overflow-wrap:anywhere]`}>
                <span className="font-mono">{call.tool}</span>
                <span className="block text-[var(--muted)] sm:hidden">{relativeTime(call.createdAt)}, {call.grantName ?? 'conexão removida'}, {formatDuration(call.durationMs)}</span>
              </td>
              <td className={`${TD} max-sm:hidden [overflow-wrap:anywhere]`}>{call.grantName ?? 'Conexão removida'}</td>
              <td className={`${TD} tabular whitespace-nowrap text-right max-sm:hidden sm:pr-8`}>{formatDuration(call.durationMs)}</td>
              <td className={`${TD} max-sm:w-px max-sm:pr-0`} title={call.error ?? undefined}><CallStatusBadge status={call.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {error && <ErrorState className="mt-4" message={error} onRetry={retry} />}
      {/* A chave muda a cada página: observar de novo garante a próxima busca quando o filtro ainda não encheu a tela. */}
      {hasMore && !error && <LoadMore key={items.length} ref={endRef} onClick={loadMore} />}
      {!hasMore && <p className="py-3 text-[var(--muted)]">Os registros ficam guardados por 30 dias.</p>}
    </div>
  );
}
