'use client';

import { useCallback, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { toast } from 'react-toastify';
import { ConnectionDetail } from '@/components/connections/connection-detail';
import { inTab, type ConnectionTab } from '@/components/connections/connection-health';
import { ConnectionList } from '@/components/connections/connection-list';
import { ConnectionScope } from '@/components/connections/connection-scope';
import { ConnectionsSkeleton, FirstConnection, NoConnections } from '@/components/connections/connection-states';
import { TokenReveal } from '@/components/connections/token-reveal';
import { useAccessSaver } from '@/components/connections/use-access-saver';
import { ErrorState } from '@/components/empty-state';
import { GrantForm } from '@/components/grant-form';
import { PageHeader } from '@/components/page-header';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { SearchField } from '@/components/ui/search-field';
import { SplitView } from '@/components/ui/split-view';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, errorMessage } from '@/lib/api';
import { withAllowed } from '@/lib/grant-access';
import { useApi } from '@/lib/hooks';
import { useLeaveGuard } from '@/lib/use-leave-guard';
import type { Grant, InstallationSummary } from '@/lib/types';

type Panel = { kind: 'detail' | 'create' | 'edit' } | { kind: 'token'; token: string; copied: boolean };

const TABS: { value: ConnectionTab; label: string }[] = [
  { value: 'active', label: 'Ativas' },
  { value: 'attention', label: 'Pedem atenção' },
  { value: 'revoked', label: 'Revogadas' },
];
const LEAVE_TEXT = { token: 'O token não aparece de novo. Sem a cópia, será preciso criar outro.', form: 'O que você escreveu aqui será perdido.' };
const lastSeen = (grant: Grant) => grant.lastUsedAt ?? grant.createdAt;

/** Agentes ligados ao Plugway e o que cada um pode usar. As rotas /new e /[id] abrem esta tela já no ponto certo. */
export function ConnectionsScreen({ initialId = null, creating = false }: { initialId?: string | null; creating?: boolean }) {
  const grants = useApi<Grant[]>('/grants');
  const installs = useApi<InstallationSummary[]>('/installations');
  const [chosenTab, setTab] = useState<ConnectionTab | null>(null);
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState(initialId);
  const [detailOpen, setDetailOpen] = useState(Boolean(initialId) || creating);
  const [panel, setPanel] = useState<Panel>({ kind: creating ? 'create' : 'detail' });
  const [formDirty, setFormDirty] = useState(false);
  const [connectorId, setConnectorId] = useState<string | null>(null);

  const all = useMemo(() => [...(grants.data ?? [])].sort((a, b) => lastSeen(b).localeCompare(lastSeen(a))), [grants.data]);
  const installations = installs.data ?? [];
  const changeAccess = useAccessSaver(installations, all, grants.setData);

  const tab = chosenTab ?? (all.find((g) => g.id === initialId)?.revokedAt ? 'revoked' : 'active');
  const term = query.trim().toLowerCase();
  const rows = all.filter((g) => inTab(g, tab) && (!term || `${g.name} ${g.tokenPrefix} ${g.clientName ?? ''} ${g.installations.map((i) => `${i.name} ${i.slug}`).join(' ')}`.toLowerCase().includes(term)));
  // O escolhido fica no painel mesmo quando uma mudança o tira do filtro, para a próxima chave não cair em outra conexão.
  const selected = all.find((g) => g.id === selectedId) ?? (selectedId && selectedId === initialId ? null : rows[0] ?? null);
  const connector = panel.kind === 'detail' && selected && !selected.revokedAt ? installations.find((i) => i.id === connectorId) : undefined;

  const pending = panel.kind === 'token' ? !panel.copied : panel.kind !== 'detail' && formDirty;
  const leaveText = panel.kind === 'token' ? LEAVE_TEXT.token : LEAVE_TEXT.form;
  useLeaveGuard(pending, leaveText);

  /** Troca o painel. Pergunta antes quando há texto por salvar ou um token que ainda não foi copiado. */
  async function go(next: { panel?: Panel; id?: string | null; open?: boolean; tab?: ConnectionTab; query?: string; connector?: string | null }) {
    if (pending && !(await confirmAction({ title: panel.kind === 'token' ? 'Fechar sem copiar o token?' : 'Descartar o que você escreveu?', description: leaveText, confirmLabel: panel.kind === 'token' ? 'Fechar assim mesmo' : 'Descartar', cancelLabel: 'Voltar', destructive: true }))) return;
    setPanel(next.panel ?? { kind: 'detail' });
    setFormDirty(false);
    setConnectorId(next.connector ?? null);
    setDetailOpen(next.open ?? false);
    if (next.id !== undefined) setSelectedId(next.id);
    if (next.tab) setTab(next.tab);
    if (next.query !== undefined) setQuery(next.query);
  }

  const markCopied = useCallback(() => setPanel((current) => (current.kind === 'token' ? { ...current, copied: true } : current)), []);

  async function revoke(grant: Grant) {
    try {
      await api.del(`/grants/${grant.id}`);
      toast.success(`${grant.name}: conexão revogada.`);
      grants.setData((current) => current?.map((g) => (g.id === grant.id ? { ...g, revokedAt: new Date().toISOString() } : g)));
      setSelectedId(null);
      setDetailOpen(false);
      setConnectorId(null);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  }

  const error = grants.error ?? installs.error;
  const ready = Boolean(grants.data && installs.data) && !error;
  const isEmpty = ready && !all.length && panel.kind === 'detail';

  function renderPanel() {
    if (panel.kind === 'token' && selected) return <TokenReveal name={selected.name} token={panel.token} onCopied={markCopied} onDone={() => go({ open: true })} />;
    if (panel.kind === 'create' || (panel.kind === 'edit' && selected)) {
      return (
        <GrantForm installations={installations} grant={panel.kind === 'edit' ? selected : null} onDirtyChange={setFormDirty}
          onCancel={() => go({ open: panel.kind === 'edit' })}
          onCreated={(grant, token) => {
            grants.setData((current) => [grant, ...(current ?? [])]);
            setSelectedId(grant.id);
            setTab('active');
            setQuery('');
            setPanel({ kind: 'token', token, copied: false });
          }}
          onUpdated={(grant) => {
            // Só nome e validade: o acesso pode ter mudado enquanto este envio ia e voltava.
            grants.setData((current) => current?.map((g) => (g.id === grant.id ? { ...g, name: grant.name, expiresAt: grant.expiresAt } : g)));
            setPanel({ kind: 'detail' });
          }} />
      );
    }
    if (!selected) return <NoConnections notFound={Boolean(selectedId)} tab={tab} query={query} />;
    return (
      <ConnectionDetail grant={selected} installations={installations} openConnector={connector?.id ?? null}
        onOpenConnector={(id) => { setSelectedId(selected.id); setQuery(''); setConnectorId(id); }}
        onChange={(update, message) => { setSelectedId(selected.id); changeAccess(selected.id, update, message); }}
        onEdit={() => { setSelectedId(selected.id); setConnectorId(null); setPanel({ kind: 'edit' }); setDetailOpen(true); }}
        onRevoke={() => revoke(selected)} />
    );
  }

  const list = connector && selected ? (
    <ConnectionScope key={`${selected.id}:${connector.id}`} grant={selected} item={connector} query={query} onBack={() => { setConnectorId(null); setQuery(''); setDetailOpen(true); }}
      onChange={(ids, text) => changeAccess(selected.id, (access) => ({ ...access, scope: withAllowed(access.scope, connector, ids) }), text)} />
  ) : rows.length ? (
    <ConnectionList grants={rows} selectedId={panel.kind === 'create' ? null : selected?.id ?? null} resetKey={`${tab}|${term}`} onSelect={(id) => go({ id, open: true })} />
  ) : <NoConnections tab={tab} query={query} />;

  return (
    <MotionConfig reducedMotion="user">
      <Tabs value={tab} onValueChange={(next) => go({ tab: next as ConnectionTab, id: null })} className="flex min-h-0 flex-1 flex-col">
        <PageHeader title="Conexões" description="Agentes ligados ao Plugway e o que cada um pode usar."
          search={!isEmpty && (
            <SearchField shortcut value={query} label={connector ? `Buscar em ${connector.name}` : 'Buscar conexão ou conector'}
              onChange={(value) => (connector || panel.kind !== 'detail' ? setQuery(value) : void go({ query: value, id: null }))} />
          )}>
          {ready && !isEmpty && <Button onClick={() => go({ panel: { kind: 'create' }, open: true })}><Plus /> Novo token</Button>}
        </PageHeader>
        {error && <ErrorState message={error} onRetry={() => { void grants.reload(); void installs.reload(); }} />}
        {!error && !ready && <ConnectionsSkeleton />}
        {isEmpty && <FirstConnection onCreate={() => go({ panel: { kind: 'create' }, open: true })} />}
        {ready && !isEmpty && (
          <>
            {!connector && (
              <TabsList aria-label="Mostrar conexões" className={detailOpen ? 'mb-4 shrink-0 max-lg:hidden' : 'mb-4 shrink-0'}>
                {TABS.map((item) => <TabsTrigger key={item.value} value={item.value}>{item.label} <span className="tabular text-[12px] font-normal">{all.filter((g) => inTab(g, item.value)).length}</span></TabsTrigger>)}
              </TabsList>
            )}
            <TabsContent value={tab} fill tabIndex={-1}>
              <SplitView list={list} detail={<div className="[&_:is(a,button,input)]:scroll-mb-24">{renderPanel()}</div>} detailKey={`${panel.kind}:${panel.kind === 'create' ? '' : selected?.id ?? 'none'}`} detailOpen={detailOpen && !connector} onBack={() => go({})} backLabel="Conexões" />
            </TabsContent>
          </>
        )}
      </Tabs>
    </MotionConfig>
  );
}
