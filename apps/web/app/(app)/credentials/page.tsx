'use client';

import Link from 'next/link';
import { KeyRound, Pencil, Trash2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { ClientSnippets } from '@/components/client-snippets';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Panel, PanelHead } from '@/components/panel';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { api, errorMessage } from '@/lib/api';
import { formatDate, relativeTime, useApi } from '@/lib/hooks';
import type { Grant } from '@/lib/types';

export default function CredentialsPage() {
  const grants = useApi<Grant[]>('/grants');

  async function revoke(g: Grant) {
    const ok = await confirmAction({
      title: `Revogar ${g.name}?`,
      description: 'Agentes usando esta credencial perdem acesso na hora. Não dá para desfazer.',
      destructive: true,
      confirmLabel: 'Revogar',
    });
    if (!ok) return;
    try {
      await api.del(`/grants/${g.id}`);
      toast.success('Credencial revogada.');
      await grants.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const active = grants.data?.filter((g) => !g.revokedAt) ?? [];
  const revoked = grants.data?.filter((g) => g.revokedAt) ?? [];

  return (
    <>
      <PageHeader title="Credenciais" description="Tokens e conexões OAuth. Cada uma libera só os MCPs que você escolher.">
        <Button asChild>
          <Link href="/credentials/new">Novo token</Link>
        </Button>
      </PageHeader>

      {grants.error && <ErrorState message={grants.error} onRetry={grants.reload} />}
      {grants.loading && <Skeleton className="h-48 w-full" />}
      {grants.data && !active.length && (
        <Panel>
          <EmptyState
            icon={KeyRound}
            title="Nenhuma credencial ativa"
            description="Crie um token para o seu agente, ou conecte um cliente com OAuth: ele aparece aqui depois da autorização."
            action={
              <Button asChild>
                <Link href="/credentials/new">Criar token</Link>
              </Button>
            }
          />
        </Panel>
      )}
      {active.length > 0 && (
        <Panel>
          <ul className="divide-y divide-[var(--border)]">
            {active.map((g) => (
              <li key={g.id} className="flex flex-wrap items-center gap-4 px-5 py-3.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-strong)]">
                  <KeyRound className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-[14px] font-medium text-[var(--title)]">
                    {g.name}
                    <Badge variant={g.type === 'oauth' ? 'info' : 'neutral'}>{g.type === 'oauth' ? `OAuth${g.clientName ? ` · ${g.clientName}` : ''}` : 'Token'}</Badge>
                    {g.expiresAt && <Badge variant="outline">expira {formatDate(g.expiresAt, false)}</Badge>}
                  </p>
                  <p className="mt-1 flex flex-wrap gap-1">
                    {g.installations.length ? (
                      g.installations.map((i) => {
                        const toolsRestricted = i.allowedTools != null;
                        const endpointsRestricted = i.allowedEndpoints != null;
                        const parts: string[] = [];
                        const tips: string[] = [];
                        if (toolsRestricted) {
                          parts.push(`${i.allowedTools!.length}/${i.toolCount ?? i.allowedTools!.length} tools`);
                          tips.push(
                            i.allowedTools!.length
                              ? `Tools liberadas: ${i.allowedTools!.join(', ')}`
                              : 'Nenhuma tool liberada',
                          );
                        }
                        if (endpointsRestricted) {
                          parts.push(`${i.allowedEndpoints!.length}/${i.endpointCount ?? i.allowedEndpoints!.length} endpoints`);
                          const slugs = i.allowedEndpointSlugs ?? [];
                          tips.push(
                            slugs.length
                              ? `Endpoints REST liberados: ${slugs.join(', ')}`
                              : 'Nenhum endpoint REST liberado',
                          );
                        }
                        return (
                          <span
                            key={i.id}
                            title={tips.length ? tips.join(' · ') : 'Todas as tools e endpoints liberados'}
                            className="code-block inline-flex items-center gap-1 rounded border border-[var(--border)] px-1.5 text-[11px] text-[var(--text)]"
                          >
                            {i.slug}
                            {parts.length > 0 && (
                              <span className="font-sans text-[10.5px] font-medium text-[var(--accent-strong)]">
                                ({parts.join(' · ')})
                              </span>
                            )}
                          </span>
                        );
                      })
                    ) : (
                      <span className="text-[12px] text-[var(--warning)]">Nenhum MCP liberado</span>
                    )}
                  </p>
                </div>
                <div className="text-right text-[12px] text-[var(--muted)]">
                  <p className="code-block">{g.tokenPrefix}…</p>
                  <p>usado {relativeTime(g.lastUsedAt)}</p>
                </div>
                <div className="flex gap-1">
                  <IconButton aria-label={`Editar ${g.name}`} asChild>
                    <Link href={`/credentials/${g.id}`}>
                      <Pencil />
                    </Link>
                  </IconButton>
                  <IconButton aria-label={`Revogar ${g.name}`} onClick={() => revoke(g)}>
                    <Trash2 />
                  </IconButton>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {revoked.length > 0 && (
        <details className="mt-5">
          <summary className="cursor-pointer text-[13px] text-[var(--muted)] hover:text-[var(--title)]">Revogadas ({revoked.length})</summary>
          <Panel className="mt-3">
            <ul className="divide-y divide-[var(--border)]">
              {revoked.map((g) => (
                <li key={g.id} className="flex items-center justify-between px-5 py-2.5 text-[13px] text-[var(--muted)]">
                  <span className="line-through">{g.name}</span>
                  <span>revogada {formatDate(g.revokedAt)}</span>
                </li>
              ))}
            </ul>
          </Panel>
        </details>
      )}

      <Panel className="mt-5">
        <PanelHead title="Conectar sem token (OAuth)" description="Clientes com OAuth abrem o Plugway para você escolher os MCPs na tela de consentimento." />
        <div className="p-5">
          <ClientSnippets initial="claude" />
        </div>
      </Panel>

    </>
  );
}
