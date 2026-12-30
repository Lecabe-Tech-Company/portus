'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { CatalogReview } from '@/components/admin/catalog-review';
import { OfficialConnectors } from '@/components/admin/official-connectors';
import { People } from '@/components/admin/people';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { KpiStrip } from '@/components/ui/kpi-strip';
import { SearchField } from '@/components/ui/search-field';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useMe } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';

type Stats = { users: number; installations: number; pendingTemplates: number; calls24h: number };
type Area = 'catalog' | 'people' | 'official';

const TITLE = 'Operação';
const SEARCH: Record<Area, string> = {
  catalog: 'Buscar conector enviado',
  people: 'Buscar por nome ou email',
  official: 'Buscar conector oficial',
};

const number = new Intl.NumberFormat('pt-BR');

function InstanceNumbers({ stats, error, onRetry }: { stats?: Stats; error: string | null; onRetry: () => void }) {
  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  const show = (value?: number) => (value === undefined ? <Skeleton className="h-8 w-16" /> : number.format(value));
  return (
    <KpiStrip className="lg:grid-cols-4" items={[
      { label: 'Esperando revisão', value: show(stats?.pendingTemplates), tone: stats?.pendingTemplates ? 'warning' : 'default' },
      { label: 'Contas', value: show(stats?.users) },
      { label: 'Conectores instalados', value: show(stats?.installations) },
      { label: 'Chamadas em 24 horas', value: show(stats?.calls24h) },
    ]} />
  );
}

function Operation() {
  const [area, setArea] = useState<Area>('catalog');
  const [query, setQuery] = useState('');
  const [detailOpen, setDetailOpen] = useState(false);
  const stats = useApi<Stats>('/admin/stats');
  // No celular o detalhe é outra tela: números e abas saem do caminho.
  const underDetail = detailOpen && 'max-lg:hidden';
  return (
    <>
      <PageHeader title={TITLE} search={<SearchField shortcut label={SEARCH[area]} value={query} onChange={setQuery} />} />
      <div className={cn('shrink-0', underDetail)}><InstanceNumbers stats={stats.data} error={stats.error} onRetry={stats.reload} /></div>
      <Tabs value={area} onValueChange={(next) => { setArea(next as Area); setQuery(''); setDetailOpen(false); }} className={cn('mt-3 flex min-h-0 flex-1 flex-col max-lg:min-h-[420px]', detailOpen && 'max-lg:mt-0')}>
        <TabsList aria-label="Áreas da operação" className={cn('shrink-0', underDetail)}>
          <TabsTrigger value="catalog">Catálogo</TabsTrigger>
          <TabsTrigger value="people">Pessoas</TabsTrigger>
          <TabsTrigger value="official">Conectores oficiais</TabsTrigger>
        </TabsList>
        <TabsContent value="catalog" fill className={cn('pt-4', detailOpen && 'max-lg:pt-0')}><CatalogReview query={query} detailOpen={detailOpen} onDetailOpenChange={setDetailOpen} onChanged={() => void stats.reload()} /></TabsContent>
        <TabsContent value="people" fill className="pt-2"><People query={query} /></TabsContent>
        <TabsContent value="official" fill className="pt-4"><OfficialConnectors query={query} /></TabsContent>
      </Tabs>
    </>
  );
}

export default function AdminPage() {
  const me = useMe();
  if (me.role === 'admin' && me.mfaEnabled) return <Operation />;
  const gate = me.role === 'admin'
    ? { icon: ShieldCheck, title: 'Falta uma etapa de segurança', description: 'Esta área mexe na conta de outras pessoas. Ative a verificação em duas etapas para abrir.', href: '/settings#mfa', label: 'Ativar verificação' }
    : { icon: Lock, title: 'Área de quem administra', description: 'Aqui a administração cuida do catálogo e das contas deste Plugway.', href: '/dashboard', label: 'Ir para a visão geral' };
  return (
    <>
      <PageHeader title={TITLE} />
      <div className="grid flex-1 place-items-center">
        <EmptyState icon={gate.icon} title={gate.title} description={gate.description} action={<Button asChild><Link href={gate.href}>{gate.label}</Link></Button>} />
      </div>
    </>
  );
}
