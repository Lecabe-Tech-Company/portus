'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Plug, Plus, SearchX, Upload } from 'lucide-react';
import { MotionConfig } from 'motion/react';
import { toast } from 'react-toastify';
import { ConnectorMosaic, MosaicSkeleton } from '@/components/connectors/connector-mosaic';
import type { CatalogActions } from '@/components/connectors/connector-tile';
import { Publications } from '@/components/connectors/publications';
import { itemsOf, NO_CATEGORY, plain, useConnectors, type ConnectorTab } from '@/components/connectors/use-connectors';
import { TemplateLogoDialog } from '@/components/connector-logo';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { TemplateDialog } from '@/components/template-form';
import { Button } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { SearchField } from '@/components/ui/search-field';
import { SearchSelect } from '@/components/ui/search-select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, errorMessage, oauthReason } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { useApi } from '@/lib/hooks';
import type { Template } from '@/lib/types';

type Tab = ConnectorTab | 'mine';
const TABS: Record<Tab, string> = { all: 'Catálogo', installed: 'Instalados', available: 'Não instalados', mine: 'Minhas publicações' };
const isTab = (value: string | null): value is Tab => value !== null && value in TABS;

const categoryOf = (item: { category: string | null }) => item.category || NO_CATEGORY;

export default function ConnectorsPage() {
  const me = useMe();
  const connectors = useConnectors();
  const mine = useApi<Template[]>('/templates/mine');
  const [asked, setAsked] = useState<Tab | null>(null);
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  const [publishing, setPublishing] = useState<{ base: Template | null } | null>(null);
  const [logoOf, setLogoOf] = useState<Template | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('oauth') === 'error') {
      toast.error(`Não foi possível conectar: ${oauthReason(params.get('reason'))}`, { autoClose: 12000 });
      window.history.replaceState(null, '', '/installations');
    }
    const tab = params.get('tab');
    if (isTab(tab)) setAsked(tab);
  }, []);

  const { installed, available, loading, error } = connectors;
  const publications = mine.data ?? [];
  // Quem ainda não instalou nada começa pelo catálogo.
  const tab: Tab = asked ?? (installed.length ? 'installed' : 'all');
  const counts: Record<Tab, number> = { all: installed.length + available.length, installed: installed.length, available: available.length, mine: publications.length };
  const tabs = (Object.keys(TABS) as Tab[]).filter((key) => key !== 'mine' || publications.length > 0);

  const term = plain(query);
  const found = useMemo(
    () => (tab === 'mine' ? [] : itemsOf({ installed, available }, tab).filter((item) => item.searchable.includes(term))),
    [installed, available, tab, term],
  );
  const foundMine = tab === 'mine' ? publications.filter((item) => plain(`${item.name} ${item.slug} ${categoryOf(item)} ${item.packageRef ?? ''}`).includes(term)) : [];
  const matching = tab === 'mine' ? foundMine : found;
  const categories = countCategories(tab === 'mine' ? publications : itemsOf({ installed, available }, tab), matching);
  const shown = useMemo(() => (category ? found.filter((item) => item.category === category) : found), [found, category]);
  const shownMine = category ? foundMine.filter((item) => categoryOf(item) === category) : foundMine;
  const filtered = Boolean(term || category);
  const nothing = !(tab === 'mine' ? shownMine : shown).length;

  const openTab = (next: Tab) => { setAsked(next); setCategory(''); };
  const clear = () => { setQuery(''); setCategory(''); };

  async function removeTemplate(template: Template) {
    const { installCount: count } = template;
    const confirmed = await confirmAction({
      title: `Excluir ${template.name}?`,
      description: count > 0
        ? `Ele sai do catálogo, e ${count === 1 ? 'a instalação ativa é removida e desconectada' : `as ${count} instalações ativas são removidas e desconectadas`}. Não dá para desfazer.`
        : 'Ele sai do catálogo de vez. Não dá para desfazer.',
      destructive: true,
      confirmLabel: 'Excluir',
    });
    if (!confirmed) return;
    setDeletingId(template.id);
    try {
      await api.del(`/admin/templates/${template.id}`);
      toast.success('Conector excluído do catálogo.');
      await Promise.all([connectors.reload(), mine.reload()]);
    } catch (cause) {
      toast.error(errorMessage(cause));
    }
    setDeletingId(null);
  }

  const actions: CatalogActions = { canManage: me.role === 'admin' && me.mfaEnabled, deletingId, onLogo: setLogoOf, onDelete: (template) => void removeTemplate(template) };

  return (
    <MotionConfig reducedMotion="user">
      <PageHeader title="Conectores MCP" description="O que os seus agentes podem usar e o que ainda dá para instalar." search={<SearchField label="Buscar conector" value={query} onChange={setQuery} shortcut />}>
        <Button variant="outline" onClick={() => setPublishing({ base: null })}><Upload aria-hidden="true" /> Publicar conector</Button>
        <Button asChild><Link href="/installations/remote"><Plus aria-hidden="true" /> Adicionar conector</Link></Button>
      </PageHeader>

      <div className="mb-4 flex shrink-0 flex-wrap items-end gap-x-4 gap-y-2 lg:border-b lg:border-[var(--border-field)]">
        <Tabs value={tab} onValueChange={(value) => openTab(value as Tab)} className="min-w-0 max-lg:w-full lg:flex-1">
          <TabsList aria-label="Visualização de conectores" className="lg:border-b-0">
            {tabs.map((key) => (
              <TabsTrigger key={key} value={key} disabled={loading}>{TABS[key]} <span className="tabular text-[12px] font-normal text-[var(--muted)]">{loading ? '' : counts[key]}</span></TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <SearchSelect aria-label="Categoria" value={category} onValueChange={setCategory} disabled={loading} className="h-8 text-[13px] max-lg:h-10 max-lg:w-full lg:mb-2 lg:w-60">
          <option value="">Todas as categorias</option>
          {categories.map(([name, count]) => <option key={name} value={name}>{`${name} (${count})`}</option>)}
        </SearchSelect>
      </div>

      {error && <ErrorState message={error} onRetry={() => void connectors.reload()} />}
      {!error && (
        <div className="flex-1 lg:-mx-1 lg:-mb-6 lg:min-h-0 lg:overflow-y-auto lg:px-1 lg:pb-6 lg:[mask-image:linear-gradient(to_bottom,#000_calc(100%-24px),transparent)] lg:[scrollbar-width:thin]">
          {loading && <MosaicSkeleton />}
          {!loading && tab !== 'mine' && <ConnectorMosaic key={tab} items={shown} label={TABS[tab]} resetKey={`${term}|${category}`} actions={actions} />}
          {!loading && tab === 'mine' && shownMine.length > 0 && <Publications items={shownMine} onNewVersion={(base) => setPublishing({ base })} />}
          {!loading && nothing && (filtered
            ? <EmptyState icon={SearchX} title="Nenhum conector encontrado" description="Tente outro nome ou outra categoria, ou conecte pelo endereço do servidor." action={<Button variant="outline" onClick={clear}>Limpar filtros</Button>} />
            : <NothingHere tab={tab} onExplore={() => openTab('all')} />)}
        </div>
      )}

      {publishing && (
        <TemplateDialog key={publishing.base?.id ?? 'new'} open base={publishing.base} onOpenChange={(open) => !open && setPublishing(null)}
          onSaved={() => { setPublishing(null); void connectors.reload(); void mine.reload(); }} />
      )}
      {logoOf && (
        <TemplateLogoDialog template={logoOf} onClose={() => setLogoOf(null)}
          onSaved={() => { setLogoOf(null); void connectors.reload(); void mine.reload(); }} />
      )}
    </MotionConfig>
  );
}

function NothingHere({ tab, onExplore }: { tab: Tab; onExplore: () => void }) {
  if (tab === 'available') return <EmptyState icon={Plug} title="Tudo do catálogo já está instalado" description="Para usar outro servidor, conecte pelo endereço dele." action={<Button asChild><Link href="/installations/remote">Adicionar conector</Link></Button>} />;
  return (
    <EmptyState icon={Plug} title="Nenhum conector instalado ainda" description="Escolha um no catálogo ou conecte pelo endereço do servidor."
      action={tab === 'installed' ? <Button onClick={onExplore}>Ver catálogo</Button> : <Button asChild><Link href="/installations/remote">Adicionar conector</Link></Button>} />
  );
}

/** Toda categoria da aba continua na lista; a busca só muda quantos conectores cada uma tem. O(n). */
function countCategories(all: readonly { category: string | null }[], matching: readonly { category: string | null }[]) {
  const counts = new Map(all.map((item) => [categoryOf(item), 0]));
  for (const item of matching) counts.set(categoryOf(item), (counts.get(categoryOf(item)) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => a.localeCompare(b, 'pt-BR'));
}
