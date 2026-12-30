'use client';

import { useMemo, useState } from 'react';
import { LockKeyhole, Plus } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { FirstValue } from '@/components/stored-values/first-value';
import { ValueDetail } from '@/components/stored-values/value-detail';
import { ValueForm } from '@/components/stored-values/value-form';
import { ValueList } from '@/components/stored-values/value-list';
import type { ValueKind } from '@/components/stored-values/value-rules';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { SearchField } from '@/components/ui/search-field';
import { Skeleton, SkeletonRows } from '@/components/ui/skeleton';
import { SplitView } from '@/components/ui/split-view';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useApi } from '@/lib/hooks';
import type { StoredValueMetadata } from '@/lib/types';
import { useLeaveGuard } from '@/lib/use-leave-guard';

type Tab = 'all' | ValueKind;
type Panel = 'detail' | 'create' | 'edit';

const TABS: { value: Tab; label: string }[] = [{ value: 'all', label: 'Todos' }, { value: 'secret', label: 'Segredos' }, { value: 'variable', label: 'Variáveis' }];
const LEAVE_TEXT = 'O que você escreveu aqui será perdido.';

export default function StoredValuesPage() {
  const { data, error, loading, reload, setData } = useApi<StoredValueMetadata[]>('/stored-values');
  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [panel, setPanel] = useState<Panel>('detail');
  const [dirty, setDirty] = useState(false);

  const all = useMemo(() => data ?? [], [data]);
  const names = useMemo(() => new Set(all.map((v) => v.name)), [all]);
  const term = query.trim().toLowerCase();
  const rows = useMemo(
    () => all.filter((v) => (tab === 'all' || v.kind === tab) && (!term || `${v.name} ${v.description} ${v.allowedOrigins.join(' ')}`.toLowerCase().includes(term))),
    [all, tab, term],
  );
  // Quem está em edição continua aberto mesmo que a busca o tire da lista.
  const selected = (panel === 'edit' ? all.find((v) => v.id === selectedId) : rows.find((v) => v.id === selectedId) ?? rows[0]) ?? null;
  const pending = panel !== 'detail' && dirty;
  useLeaveGuard(pending, LEAVE_TEXT);

  /** Troca o painel e pergunta antes quando há algo escrito. */
  async function go(next: { panel?: Panel; id?: string | null; open?: boolean; tab?: Tab; query?: string }) {
    if (pending && !(await confirmAction({ title: 'Descartar o que você escreveu?', description: LEAVE_TEXT, confirmLabel: 'Descartar', cancelLabel: 'Continuar editando', destructive: true }))) return;
    setPanel(next.panel ?? 'detail');
    setDirty(false);
    setDetailOpen(next.open ?? false);
    if (next.id !== undefined) setSelectedId(next.id);
    if (next.tab) setTab(next.tab);
    if (next.query !== undefined) setQuery(next.query);
  }

  function saved(value: StoredValueMetadata) {
    // A lista segue a ordem do servidor, por nome.
    setData((current) => [...(current ?? []).filter((v) => v.id !== value.id), value].sort((a, b) => a.name.localeCompare(b.name)));
    setPanel('detail');
    setDirty(false);
    setSelectedId(value.id);
    setQuery('');
    if (tab !== value.kind) setTab('all');
  }

  const create = () => go({ panel: 'create', open: true });
  const isEmpty = !loading && !error && !all.length && panel === 'detail';

  const detail = panel === 'create' || (panel === 'edit' && selected) ? (
    <ValueForm item={panel === 'edit' ? selected : null} initialKind={tab === 'variable' ? 'variable' : 'secret'} taken={names} onDirtyChange={setDirty}
      onCancel={() => go({ open: panel === 'edit' })} onSaved={saved} onReload={() => { setPanel('detail'); setDirty(false); void reload(); }} />
  ) : selected && (
    <ValueDetail value={selected} onEdit={() => go({ panel: 'edit', id: selected.id, open: true })} onStale={() => void reload()}
      onRemoved={() => { setData((current) => current?.filter((v) => v.id !== selected.id)); setSelectedId(null); setDetailOpen(false); }} />
  );
  const list = rows.length
    ? <ValueList values={rows} selectedId={panel === 'create' ? null : selected?.id ?? null} resetKey={`${tab}|${term}`} onSelect={(id) => go({ id, open: true })} />
    : <EmptyState icon={LockKeyhole} title={term ? 'Nada encontrado' : 'Nenhum valor aqui'} description={term ? `Nenhum valor com “${query.trim()}”.` : 'Use Novo valor para guardar o primeiro.'}
        action={<Button type="button" variant="outline" onClick={() => go({ tab: 'all', query: '' })}>Ver todos</Button>} />;

  return (
    <MotionConfig reducedMotion="user">
      <Tabs value={tab} onValueChange={(next) => go({ tab: next as Tab, id: null })} className="flex min-h-0 flex-1 flex-col">
        <PageHeader title="Segredos e variáveis" description="Valores que os endpoints das suas APIs reaproveitam. Segredos ficam cifrados."
          search={!isEmpty && <SearchField shortcut label="Buscar segredo ou variável" value={query} onChange={(value) => (panel === 'detail' ? void go({ query: value }) : setQuery(value))} />}>
          {!isEmpty && !loading && !error && <Button onClick={create}><Plus /> Novo valor</Button>}
        </PageHeader>
        {error && <ErrorState message={error} onRetry={reload} />}
        {loading && <ValuesSkeleton />}
        {isEmpty && <FirstValue onCreate={create} />}
        {!loading && !error && !isEmpty && (
          <>
            <TabsList aria-label="Filtrar valores" className={detailOpen ? 'mb-4 shrink-0 max-lg:hidden' : 'mb-4 shrink-0'}>
              {TABS.map((item) => <TabsTrigger key={item.value} value={item.value}>{item.label} <span className="tabular text-[12px] font-normal">{item.value === 'all' ? all.length : all.filter((v) => v.kind === item.value).length}</span></TabsTrigger>)}
            </TabsList>
            <TabsContent value={tab} fill tabIndex={-1}>
              {detail
                ? <SplitView list={list} detail={<div className="[&_:is(a,button,input,textarea)]:scroll-mb-24">{detail}</div>} detailKey={`${panel}:${panel === 'create' ? '' : selected?.id}`} detailOpen={detailOpen} onBack={() => go({})} backLabel="Voltar à lista" />
                : list}
            </TabsContent>
          </>
        )}
      </Tabs>
    </MotionConfig>
  );
}

function ValuesSkeleton() {
  return (
    <>
      <div className="mb-4 flex h-10 items-center gap-6 border-b border-[var(--border-field)]"><Skeleton className="h-4 w-14" /><Skeleton className="h-4 w-20" /><Skeleton className="h-4 w-20" /></div>
      <div className="grid min-h-0 flex-1 gap-6 overflow-hidden lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)]">
        <SkeletonRows count={8} />
        <Skeleton className="rounded-[var(--radius-tile)] max-lg:hidden" />
      </div>
    </>
  );
}
