'use client';

import Link from 'next/link';
import { toast } from 'react-toastify';
import { Breakable } from '@/components/breakable';
import { CopyLine } from '@/components/copy-line';
import { ConfirmInPlace, DetailActions, DetailLines, DetailSection } from '@/components/detail-panel';
import { ErrorState } from '@/components/empty-state';
import { KIND, reference } from '@/components/stored-values/value-rules';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { api, errorMessage } from '@/lib/api';
import { formatDate, relativeTime, useApi } from '@/lib/hooks';
import type { StoredValueMetadata, StoredValueUsage } from '@/lib/types';

export function ValueDetail({ value, onEdit, onRemoved, onStale }: { value: StoredValueMetadata; onEdit: () => void; onRemoved: () => void; onStale: () => void }) {
  const usage = useApi<StoredValueUsage[]>(`/stored-values/${value.id}/where-used`);
  const { icon: Icon, label } = KIND[value.kind];
  const secret = value.kind === 'secret';

  async function remove() {
    try {
      await api.del(`/stored-values/${value.id}`, { revision: value.revision });
      toast.success(`${value.name} excluído.`);
      onRemoved();
    } catch (error) {
      // Alguém passou a usar ou mudou o valor: a tela mostra a situação nova.
      toast.error(errorMessage(error));
      void usage.reload();
      onStale();
    }
  }

  const edit = <Button type="button" variant="outline" onClick={onEdit}>{secret ? 'Editar ou trocar valor' : 'Editar'}</Button>;
  return (
    <>
      <h2 className="font-mono text-[16px] font-semibold leading-6 text-[var(--title)] [overflow-wrap:anywhere]"><Breakable text={value.name} /></h2>
      <p className="mt-1 text-[13px] leading-5 [overflow-wrap:anywhere]">{value.description || 'Sem descrição.'}</p>
      <p className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-[var(--muted)]" title={formatDate(value.updatedAt)}>
        <Icon className="size-4" aria-hidden="true" /> {label} <span aria-hidden="true">·</span> Atualizado {relativeTime(value.updatedAt)}
      </p>

      <DetailSection title="Como usar nos endpoints">
        <CopyLine value={reference(value.kind, value.name)} label={`Copiar referência de ${value.name}`} />
      </DetailSection>
      <DetailSection title="Valor">
        {secret
          ? <p className="text-[13px] leading-5">Guardado cifrado. Não aparece de novo, nem para você.</p>
          : <p className="font-mono text-[13px] leading-5 text-[var(--title)] [overflow-wrap:anywhere]">{value.value || 'Vazio'}</p>}
      </DetailSection>
      {secret && (
        <DetailSection title="Enviado só para">
          <DetailLines>{value.allowedOrigins.map((origin) => <li key={origin} className="py-1.5 font-mono [overflow-wrap:anywhere]"><Breakable text={origin} /></li>)}</DetailLines>
        </DetailSection>
      )}
      <DetailSection title="Quem usa">
        {usage.error && <ErrorState message={usage.error} onRetry={usage.reload} />}
        {usage.loading && <Skeleton className="h-16" />}
        {usage.data?.length === 0 && <p className="text-[13px] leading-5">Nenhum endpoint usa este valor.</p>}
        {!!usage.data?.length && (
          <DetailLines>
            {usage.data.map((endpoint) => (
              <li key={endpoint.id}>
                <Link href={`/endpoints/${endpoint.id}`} title={endpoint.slug} className="flex min-h-8 items-center justify-between gap-4 hover:underline max-lg:min-h-11">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{endpoint.name}{!endpoint.enabled && <span className="text-[var(--muted)]"> (rascunho)</span>}</span>
                  <span className="shrink-0 font-mono text-[12px] text-[var(--muted)]">{endpoint.method}</span>
                </Link>
              </li>
            ))}
          </DetailLines>
        )}
      </DetailSection>

      {usage.data?.length === 0 ? (
        <ConfirmInPlace label="Excluir" confirmLabel="Excluir de vez" consequence={`${value.name} é apagado e não dá para recuperar.`} onConfirm={remove}>{edit}</ConfirmInPlace>
      ) : (
        <DetailActions>
          {edit}
          {!!usage.data?.length && <p className="w-full text-[13px] text-[var(--muted)]">Para excluir, tire antes dos endpoints que usam.</p>}
        </DetailActions>
      )}
    </>
  );
}
