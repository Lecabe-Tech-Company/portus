'use client';

import { use, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { RefreshCw, Wrench } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { toast } from 'react-toastify';
import { ConnectorAccessTab } from '@/components/connector/connector-access';
import { ConnectorCallsTab, type CallView } from '@/components/connector/connector-calls';
import { ConnectorConfigTab } from '@/components/connector/connector-config';
import { ConnectorMetrics } from '@/components/connector/connector-metrics';
import { ConnectorSkeleton } from '@/components/connector/connector-skeleton';
import { ConnectorSummary, NewVersionStrip } from '@/components/connector/connector-summary';
import { diagnoseConnector } from '@/components/connector/diagnosis';
import { toolsLabel } from '@/components/connector/format';
import { allowedToolCount } from '@/components/connector/tool-access';
import { useConnectorAccess } from '@/components/connector/use-connector-access';
import { useConnectorUsage } from '@/components/connector/use-connector-usage';
import { ConnectorGuides, hasGuides } from '@/components/connector-guides';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { ToolBrowser, type ToolView } from '@/components/tool-browser';
import { Button } from '@/components/ui/button';
import { SearchField } from '@/components/ui/search-field';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { relativeTime, useApi } from '@/lib/hooks';
import type { InstallationDetail, OAuthRegistrationInfo, Template } from '@/lib/types';
import { cn } from '@/lib/utils';
import { ConnectorTabBar, type ConnectorTab } from './connector-tab-bar';
import { useConnectorActions } from './use-connector-actions';

const PENDING_POLL_MS = 4000;
const BACK = { label: 'Conectores', href: '/installations' };

export default function ConnectorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const search = useSearchParams();
  const { data: inst, error, loading, reload } = useApi<InstallationDetail>(`/installations/${id}`);

  useEffect(() => {
    if (search.get('oauth') !== 'ok') return;
    toast.success('Conta conectada.');
    router.replace(`/installations/${id}`);
  }, [search, router, id]);

  // Enquanto o conector inicia, confere de tempos em tempos até ele responder.
  useEffect(() => {
    if (inst?.status !== 'pending') return;
    const timer = setTimeout(() => void reload(), PENDING_POLL_MS);
    return () => clearTimeout(timer);
  }, [inst, reload]);

  if (inst) return <MotionConfig reducedMotion="user"><Connector inst={inst} reload={reload} /></MotionConfig>;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Conector" back={BACK} />
      {error ? <ErrorState message={error} onRetry={reload} /> : loading && <ConnectorSkeleton />}
    </div>
  );
}

function Connector({ inst, reload }: { inst: InstallationDetail; reload: () => Promise<void> }) {
  const { id, template } = inst;
  const [tab, setTab] = useState<ConnectorTab>('tools');
  const [toolView, setToolView] = useState<ToolView>('all');
  const [callView, setCallView] = useState<CallView>('all');
  // A busca da Visão geral abre o conector já com a ferramenta filtrada.
  const [query, setQuery] = useState(useSearchParams().get('q') ?? '');
  const [detailOpen, setDetailOpen] = useMobileDetail();

  const toolNames = useMemo(() => new Set(inst.tools.map((tool) => tool.name)), [inst.tools]);
  const usage = useConnectorUsage(id, inst.slug);
  const access = useConnectorAccess(id, toolNames, inst.transport === 'builtin');
  const registration = useApi<OAuthRegistrationInfo>(inst.upstreamAuth === 'oauth' ? `/installations/${id}/oauth/registration` : null);
  // Categoria e frase vêm do catálogo; conector por URL não tem as duas.
  const catalog = useApi<Template[]>(template ? '/catalog' : null);
  const entry = catalog.data?.find((item) => item.id === template?.id);
  const actions = useConnectorActions(id, {
    reload,
    openSettings: () => setTab('config'),
    openErrors: () => { setCallView('failed'); setTab('calls'); },
  });

  const diagnosis = diagnoseConnector(inst, registration.data);
  const connections = access.grants.filter((grant) => allowedToolCount(grant, id, toolNames) > 0).length;
  const idle = usage.byTool ? inst.tools.filter((tool) => !usage.byTool!.get(tool.name)?.calls).length : undefined;
  const openTab = (next: ConnectorTab) => { setDetailOpen(false); setTab(next); };
  const guide = { callbackUrl: inst.oauth?.callbackUrl, clientMetadataUrl: inst.oauth?.clientMetadataUrl };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader
        title={inst.name}
        back={BACK}
        search={<SearchField shortcut label={`Buscar ferramenta em ${inst.name}`} value={query} onChange={(value) => { setQuery(value); if (tab !== 'tools') openTab('tools'); else setDetailOpen(false); }} />}
      >
        <Button variant="outline" onClick={actions.refresh} loading={actions.busy === 'refresh'} disabled={inst.status === 'pending'} aria-label="Atualizar ferramentas" title="Atualizar ferramentas">
          <RefreshCw /> Atualizar ferramentas
        </Button>
      </PageHeader>

      <div className={cn('shrink-0', detailOpen && 'max-lg:hidden')}>
        <ConnectorSummary
          inst={inst}
          category={entry?.category}
          description={entry?.description}
          diagnosis={diagnosis}
          busy={actions.busy}
          onFix={actions.fix}
          onRetry={actions.refresh}
          onGuide={diagnosis?.fix && template?.setupGuide ? () => openTab('guide') : undefined}
        />
        {inst.newerVersion && <NewVersionStrip version={inst.newerVersion} busy={actions.busy === 'upgrade'} onUpgrade={actions.upgrade} />}
        {usage.error && !usage.totals
          ? <ErrorState className="mt-4" message="Não foi possível carregar o uso deste conector." onRetry={usage.reload} />
          : <ConnectorMetrics totals={usage.totals} />}
      </div>

      <Tabs className="flex min-h-0 flex-1 flex-col" value={tab} onValueChange={(value) => openTab(value as ConnectorTab)}>
        <ConnectorTabBar
          className={cn(detailOpen && 'max-lg:hidden')}
          tab={tab}
          installationId={id}
          tools={inst.tools.length}
          connections={connections}
          idle={idle}
          hasGuide={hasGuides(template)}
          toolView={toolView}
          onToolView={setToolView}
          callView={callView}
          onCallView={setCallView}
        />
        <TabsContent value="tools" fill>
          {inst.tools.length ? (
            <ToolBrowser
              tools={inst.tools}
              usage={usage.byTool}
              usageFailed={Boolean(usage.error)}
              query={query}
              view={toolView}
              access={access}
              detailOpen={detailOpen}
              onDetailOpenChange={setDetailOpen}
              onOpenAccess={() => openTab('access')}
              footnote={`${toolsLabel(inst.tools.length)}, lista atualizada ${relativeTime(inst.toolsRefreshedAt)}.`}
            />
          ) : (
            <EmptyState
              icon={Wrench}
              title={inst.status === 'pending' ? 'Buscando as ferramentas' : 'Nenhuma ferramenta ainda'}
              description={inst.status === 'pending' ? 'A lista aparece aqui assim que o conector responder.' : 'Quando o conector responder, cada ferramenta aparece aqui com o uso e quem pode chamar.'}
            />
          )}
        </TabsContent>
        <TabsContent value="access" fill>
          <ConnectorAccessTab inst={inst} access={access} toolNames={toolNames} callsByGrant={usage.callsByGrant} />
        </TabsContent>
        <TabsContent value="calls" fill><ConnectorCallsTab installationId={id} view={callView} /></TabsContent>
        <TabsContent value="config" fill>
          <ConnectorConfigTab inst={inst} registration={registration.data} connections={access.loading ? undefined : connections} reload={reload} />
        </TabsContent>
        {template && hasGuides(template) && (
          <TabsContent value="guide" fill>
            <div className="min-h-0 flex-1 lg:overflow-y-auto lg:[scrollbar-width:thin]"><ConnectorGuides {...template} name={inst.name} vars={guide} /></div>
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

/** No celular o detalhe é outra tela: abre no topo e, ao voltar, a lista reaparece onde estava. */
function useMobileDetail() {
  const [open, setOpen] = useState(false);
  const listTop = useRef(0);
  const main = () => document.getElementById('main');
  useEffect(() => {
    main()?.scrollTo({ top: open ? 0 : listTop.current });
  }, [open]);
  const change = (next: boolean) => {
    if (next && !open) listTop.current = main()?.scrollTop ?? 0;
    setOpen(next);
  };
  return [open, change] as const;
}
