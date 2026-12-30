'use client';

import { KeyRound } from 'lucide-react';
import type { ConnectionTab } from '@/components/connections/connection-health';
import { EmptyState } from '@/components/empty-state';
import { PlatformConnect } from '@/components/platform-connect';
import { Button } from '@/components/ui/button';
import { Skeleton, SkeletonRows } from '@/components/ui/skeleton';

export function ConnectionsSkeleton() {
  return (
    <>
      <div className="mb-4 flex h-10 items-center gap-6 border-b border-[var(--border-field)]"><Skeleton className="h-4 w-16" /><Skeleton className="h-4 w-28" /><Skeleton className="h-4 w-20" /></div>
      <div className="grid min-h-0 flex-1 gap-6 overflow-hidden lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)]">
        <SkeletonRows count={7} />
        <Skeleton className="rounded-[var(--radius-tile)] max-lg:hidden" />
      </div>
    </>
  );
}

const EMPTY: Record<ConnectionTab, { title: string; text: string }> = {
  active: { title: 'Nenhuma conexão ativa', text: 'Crie um token ou ligue um agente pelo login no navegador.' },
  attention: { title: 'Nada pede atenção', text: 'Aparece aqui a conexão perto de vencer, parada ou com conector que não responde.' },
  revoked: { title: 'Nenhuma conexão revogada', text: 'As conexões revogadas ficam guardadas aqui para consulta.' },
};

export function NoConnections({ tab, query, notFound }: { tab: ConnectionTab; query: string; notFound?: boolean }) {
  if (notFound) return <EmptyState icon={KeyRound} title="Conexão não encontrada" description="Ela não existe mais ou é de outra conta. Escolha outra na lista." />;
  if (query.trim()) return <EmptyState icon={KeyRound} title="Nada encontrado" description={`Nenhuma conexão com “${query.trim()}”.`} />;
  return <EmptyState icon={KeyRound} title={EMPTY[tab].title} description={EMPTY[tab].text} />;
}

/** Primeira visita: o caminho mais curto é ligar um agente pelo navegador; o token serve às automações. */
export function FirstConnection({ onCreate }: { onCreate: () => void }) {
  return (
    <section className="max-w-[640px] py-6 lg:py-12">
      <h2 className="text-[32px] leading-10 text-[var(--title)] max-sm:text-[24px] max-sm:leading-8">Ligue o primeiro agente</h2>
      <p className="mt-3 text-[16px] leading-6">Escolha onde você usa inteligência artificial. O agente entra com a sua conta pelo navegador e aparece aqui, e você decide o que ele pode usar.</p>
      <PlatformConnect popover className="mt-6" />
      <p className="mt-8 flex flex-wrap items-center gap-3 text-[14px]">Uma automação sem navegador? <Button type="button" variant="outline" onClick={onCreate}>Criar um token</Button></p>
    </section>
  );
}
