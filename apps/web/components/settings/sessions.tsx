'use client';

import { useState } from 'react';
import { Monitor, Smartphone } from 'lucide-react';
import { ErrorState } from '@/components/empty-state';
import { Setting } from '@/components/settings/section';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { deviceName } from '@/lib/device-name';
import { formatDate, relativeTime, useApi } from '@/lib/hooks';
import type { Session } from '@/lib/types';

const FEW = 5;

/** O servidor lista as sessões, mas não encerra uma por uma: quem precisa derrubar as outras troca a senha. */
export function Sessions() {
  const { data, error, reload } = useApi<Session[]>('/account/sessions');
  const [all, setAll] = useState(false);
  const shown = all ? data : data?.slice(0, FEW);
  return (
    <Setting title="Onde você está conectado" description="Não reconhece algum? Troque a senha para sair dos outros.">
      {error && <ErrorState message={error} onRetry={reload} />}
      {!data && !error && (
        <div role="status" aria-label="Carregando" className="grid gap-2">
          <Skeleton className="h-10" />
          <Skeleton className="h-10" />
        </div>
      )}
      <ul>
        {shown?.map((session) => {
          const { name, mobile } = deviceName(session.userAgent);
          const Icon = mobile ? Smartphone : Monitor;
          return (
            <li key={session.id} title={session.userAgent ?? undefined} className="flex min-h-12 items-center gap-3 py-2 text-[14px]">
              <Icon className="size-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
              <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-6">
                <span className="font-[475] text-[var(--title)] [overflow-wrap:anywhere]">{name}</span>
                <span className="text-[13px] text-[var(--muted)]" title={`Entrou em ${formatDate(session.createdAt)}`}>
                  {session.ip && <span className="tabular [overflow-wrap:anywhere]">{session.ip}, </span>}ativa {relativeTime(session.lastSeenAt)}
                </span>
              </span>
            </li>
          );
        })}
      </ul>
      {data && data.length > FEW && !all && <Button variant="link" onClick={() => setAll(true)} className="mt-2 pointer-coarse:h-10">Ver as {data.length}</Button>}
    </Setting>
  );
}
