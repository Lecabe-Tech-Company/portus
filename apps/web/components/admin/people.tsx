'use client';

import { useState } from 'react';
import { SearchX } from 'lucide-react';
import { toast } from 'react-toastify';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { LoadMore } from '@/components/ui/load-more';
import { SkeletonRows } from '@/components/ui/skeleton';
import { api, errorMessage } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { formatDate, useApi } from '@/lib/hooks';
import type { AdminUser } from '@/lib/types';
import { useDebounced } from '@/lib/use-debounced';
import { useInfinite } from '@/lib/use-infinite';

const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`;

/** Só o que muda o que a pessoa pode fazer: suspensa vem antes de tudo. */
function AccountState({ user }: { user: AdminUser }) {
  if (user.suspendedAt) return <StatusBadge tone="destructive" label="Suspensa" />;
  if (!user.emailVerifiedAt) return <StatusBadge tone="warning" label="Email pendente" />;
  return <StatusBadge tone={user.mfaEnabledAt ? 'positive' : 'neutral'} label={user.mfaEnabledAt ? 'Com duas etapas' : 'Sem duas etapas'} />;
}

function PersonRow({ user, isMe, onChanged }: { user: AdminUser; isMe: boolean; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const suspended = Boolean(user.suspendedAt);

  async function toggle() {
    if (!suspended && !(await confirmAction({
      title: `Suspender ${user.name}?`,
      description: 'A pessoa sai na hora, os conectores param e as conexões dela deixam de funcionar até você reativar.',
      destructive: true,
      confirmLabel: 'Suspender',
    }))) return;
    setBusy(true);
    try {
      await api.post(`/admin/users/${user.id}/${suspended ? 'unsuspend' : 'suspend'}`);
      await onChanged();
      toast.success(suspended ? 'Conta reativada.' : 'Conta suspensa.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setBusy(false);
  }

  return (
    <li className="grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-3 lg:grid-cols-[40px_minmax(0,2fr)_minmax(136px,1fr)_minmax(200px,1fr)_minmax(136px,160px)_104px]">
      <span aria-hidden="true" className="grid size-10 place-items-center rounded-full bg-[var(--tile)] text-[14px] font-semibold text-[var(--title)] max-lg:row-span-3 max-lg:self-start">{(user.name.trim()[0] ?? 'P').toUpperCase()}</span>
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 text-[14px] font-semibold text-[var(--title)] [overflow-wrap:anywhere]">
          {user.name}
          {user.role === 'admin' && <Badge>Administra</Badge>}
        </p>
        <p className="text-[13px] text-[var(--muted)] [overflow-wrap:anywhere]">{user.email}</p>
      </div>
      <div className="max-lg:col-start-2 max-lg:row-start-2"><AccountState user={user} /></div>
      <p className="tabular text-[13px] max-lg:col-start-2 max-lg:row-start-3">{count(user.installations, 'conector', 'conectores')}, {count(user.grants, 'conexão', 'conexões')}</p>
      <p className="text-[13px] text-[var(--muted)] max-lg:hidden">desde {formatDate(user.createdAt, false)}</p>
      <div className="flex justify-end max-lg:col-start-3 max-lg:row-start-1 max-lg:self-start">
        {isMe ? <span className="text-[13px] text-[var(--muted)]">Você</span> : (
          <Button variant={suspended ? 'outline' : 'ghost'} loading={busy} onClick={toggle} aria-label={`${suspended ? 'Reativar' : 'Suspender'} ${user.name}`} className="pointer-coarse:h-10 max-sm:px-3">{suspended ? 'Reativar' : 'Suspender'}</Button>
        )}
      </div>
    </li>
  );
}

/** Contas da instância. A busca é do servidor, que devolve no máximo 500 por vez. */
export function People({ query }: { query: string }) {
  const me = useMe();
  const search = useDebounced(query.trim());
  const { data, error, loading, reload } = useApi<AdminUser[]>(`/admin/users${search ? `?q=${encodeURIComponent(search)}` : ''}`);
  const { visible, hasMore, showMore, endRef } = useInfinite(data ?? [], { resetKey: search });

  if (error) return <ErrorState message={error} onRetry={reload} />;
  if (loading) return <SkeletonRows count={6} rowHeight={64} />;
  if (!data?.length) return <EmptyState icon={SearchX} title="Ninguém com esse nome" description="Procure pelo nome ou pelo email da conta." />;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pr-1 [scrollbar-width:thin]">
      <ul className="divide-y divide-[var(--border)]">
        {visible.map((user) => <PersonRow key={user.id} user={user} isMe={user.id === me.id} onChanged={reload} />)}
      </ul>
      {hasMore && <LoadMore ref={endRef} onClick={showMore} />}
    </div>
  );
}
