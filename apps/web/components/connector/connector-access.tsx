'use client';

import Link from 'next/link';
import { KeyRound } from 'lucide-react';
import { motion } from 'motion/react';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { LoadMore } from '@/components/ui/load-more';
import { SkeletonRows } from '@/components/ui/skeleton';
import { relativeTime } from '@/lib/hooks';
import { useInfinite } from '@/lib/use-infinite';
import type { Grant, InstallationDetail } from '@/lib/types';
import { plural, toolsLabel } from './format';
import { allowedToolCount } from './tool-access';
import { UsageBar } from './usage-bar';
import type { ConnectorAccess } from './use-connector-access';

function scopeText(count: number, total: number) {
  if (!count) return 'Sem acesso';
  return count === total ? `Todas as ${toolsLabel(total)}` : `${count} de ${toolsLabel(total)}`;
}

/** Quem usa o conector: cada conexão, quanto dele está liberado e a troca de tudo de uma vez. */
export function ConnectorAccessTab({ inst, access, toolNames, callsByGrant }: {
  inst: InstallationDetail;
  access: ConnectorAccess;
  toolNames: ReadonlySet<string>;
  callsByGrant: Map<string | null, number>;
}) {
  const { visible, hasMore, showMore, endRef } = useInfinite(access.grants);
  if (access.error) return <ErrorState message={access.error} onRetry={access.reload} />;
  if (access.loading) return <SkeletonRows count={4} rowHeight={72} />;
  if (!access.grants.length) {
    return (
      <EmptyState
        icon={KeyRound}
        title="Nenhum agente conectado"
        description={`Conecte o Claude Code, o Cursor ou outro agente e escolha o que ele pode usar de ${inst.name}.`}
        action={<Button asChild><Link href="/credentials/new">Conectar um agente</Link></Button>}
      />
    );
  }

  async function blockAll(grant: Grant) {
    const ok = await confirmAction({
      title: `Tirar o acesso de ${grant.name}?`,
      description: `${grant.name} deixa de ver e de chamar as ferramentas de ${inst.name}. O resto do acesso dessa conexão continua igual.`,
      destructive: true,
      confirmLabel: 'Tirar acesso',
    });
    if (ok) await access.setAll(grant.id, false);
  }

  const total = toolNames.size;
  return (
    <div className="min-h-0 flex-1 lg:overflow-y-auto lg:[scrollbar-width:thin]">
      <ul className="divide-y divide-[var(--border)]">
        {visible.map((grant, index) => {
          const count = allowedToolCount(grant, inst.id, toolNames);
          const calls = callsByGrant.get(grant.id) ?? 0;
          return (
            <motion.li
              key={grant.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: Math.min(index, 8) * 0.03 }}
              className="flex flex-wrap items-center gap-x-6 gap-y-2 py-4 text-[13px] leading-5 lg:pr-2"
            >
              <div className="min-w-0 flex-[1_1_11rem]">
                <p className="text-[14px] font-semibold text-[var(--title)] [overflow-wrap:anywhere]">{grant.name}</p>
                <p className="text-[var(--muted)]">{grant.type === 'oauth' ? 'Login no navegador' : 'Token manual'}</p>
              </div>
              <div className="min-w-0 flex-[2_1_15rem]">
                <p className="text-[var(--title)]">{scopeText(count, total)}</p>
                <UsageBar share={total ? count / total : 0} className="mt-2" />
              </div>
              <p className="min-w-0 flex-[1_1_10rem] text-[var(--muted)]">
                {calls ? `${plural(calls, 'chamada', 'chamadas')} em 7 dias` : 'Sem chamadas em 7 dias'}
                <br />
                {grant.lastUsedAt ? `Conexão usada ${relativeTime(grant.lastUsedAt)}` : 'Conexão nunca usada'}
              </p>
              <div className="flex flex-wrap items-center gap-2 lg:w-[272px] lg:justify-end">
                <Button asChild variant="ghost" className="max-lg:h-10"><Link href={`/credentials/${grant.id}`} aria-label={`Escolher ferramentas de ${grant.name}`}>Escolher</Link></Button>
                {inst.transport !== 'builtin' && (count === total ? (
                  <Button variant="outline" className="min-w-36 max-lg:h-10" loading={access.isSaving(grant.id)} onClick={() => blockAll(grant)}>Bloquear todas</Button>
                ) : (
                  <Button variant="outline" className="min-w-36 max-lg:h-10" loading={access.isSaving(grant.id)} onClick={() => access.setAll(grant.id, true)}>Liberar todas</Button>
                ))}
              </div>
            </motion.li>
          );
        })}
      </ul>
      {hasMore && <LoadMore ref={endRef} onClick={showMore} />}
    </div>
  );
}
