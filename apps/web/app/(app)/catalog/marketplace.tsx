'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowRight, Braces, Plus, Plug, Search, Store } from 'lucide-react';
import { ConnectorLogo } from '@/components/connector-logo';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DataTablePagination, usePagination } from '@/components/ui/data-table';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { SkeletonRows } from '@/components/ui/skeleton';
import { useApi } from '@/lib/hooks';
import { officialApiAuthLabels, type InstallationSummary, type OfficialRestApi, type RestApiDefinitionSummary, type Template } from '@/lib/types';

type Kind = 'all' | 'mcp' | 'rest';
const kinds = [{ id: 'all', name: 'Todos' }, { id: 'mcp', name: 'MCP' }, { id: 'rest', name: 'APIs REST' }] as const;
const sourceLabels: Record<string, string> = { oficial: 'Oficial do Plugway', comunidade: 'Comunidade', privado: 'Privado' };

function fold(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

export function Marketplace({ defaultKind = 'all' }: { defaultKind?: Kind }) {
  const params = useSearchParams();
  const type = params.get('tipo') ?? defaultKind;
  const kind: Kind = type === 'mcp' || type === 'rest' ? type : 'all';
  const query = params.get('q') ?? '';
  const category = params.get('categoria') ?? '';
  const origin = kind === 'rest' ? '' : params.get('origem') ?? '';
  const mcp = useApi<Template[]>('/catalog');
  const rest = useApi<OfficialRestApi[]>('/rest-endpoints/import/official');
  const installations = useApi<InstallationSummary[]>('/installations');
  const definitions = useApi<RestApiDefinitionSummary[]>('/rest-api-definitions');

  function setFilters(values: Record<string, string>) {
    const next = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(values)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    window.history.replaceState(null, '', window.location.pathname + (next.size ? '?' + next.toString() : ''));
  }

  const mcpEntries = kind === 'rest' ? [] : (mcp.data ?? []).filter(item => item.transport !== 'builtin').map(item => {
    const installed = installations.data?.find(({ template }) => template && (template.id === item.id || template.slug === item.slug));
    const auth = item.upstreamAuth === 'oauth' ? 'OAuth 2.0' : item.upstreamAuth === 'headers' ? 'Credenciais próprias' : '';
    return {
      key: item.id, name: item.name, category: item.category, summary: item.description,
      source: item.official ? 'oficial' : item.visibility === 'private' ? 'privado' : 'comunidade',
      kind: 'MCP', auth, installed: Boolean(installed), count: null,
      logo: <ConnectorLogo logoUrl={item.logoUrl} name={item.name} transport={item.transport} size="md" />,
      search: [item.slug, item.author?.name].filter(Boolean).join(' '),
      href: installed ? `/installations/${installed.id}` : `/installations/new?template=${item.id}`,
      action: installed ? 'Gerenciar' : 'Conectar',
    };
  });
  const restEntries = kind === 'mcp' ? [] : (rest.data ?? []).map(item => ({
    key: item.slug, name: item.name, category: item.category, summary: item.summary,
    source: 'oficial', kind: 'API REST', auth: officialApiAuthLabels[item.authentication],
    installed: definitions.data?.some(({ slug, sourceFormat, docsUrl }) => slug === item.slug && sourceFormat === 'official-rest' && docsUrl === item.docsUrl),
    count: item.operations.length,
    logo: <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--accent-strong)]"><Braces size={19} aria-hidden /></span>,
    search: [item.slug, ...item.operations.flatMap(({ name, path }) => [name, path])].join(' '),
    href: `/catalog/apis/${item.slug}`, action: 'Ver endpoints',
  }));
  const entries = [...mcpEntries, ...restEntries];
  const categories = [...new Set(entries.map(item => item.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const terms = fold(query).split(/\s+/).filter(Boolean);
  const filtered = entries.filter(item => {
    const source = sourceLabels[item.source];
    const searchable = fold([item.name, item.summary, item.category, item.kind, item.auth, source, item.search].join(' '));
    return (!category || item.category === category)
      && (!origin || item.source === origin)
      && terms.every(term => searchable.includes(term));
  }).sort((a, b) => Number(b.source === 'oficial') - Number(a.source === 'oficial') || a.name.localeCompare(b.name, 'pt-BR'));
  const pager = usePagination(filtered, { pageSize: 24, itemLabel: 'integrações', resetKey: [kind, query, category, origin].join('|') });
  const loading = (kind !== 'rest' && mcp.loading) || (kind !== 'mcp' && rest.loading);
  const activeSources = [kind !== 'rest' ? mcp : null, kind !== 'mcp' ? rest : null];

  return (
    <div className="min-w-0">
      <PageHeader title="Marketplace" description="Encontre conectores MCP e APIs para automatizar os fluxos da sua empresa.">
        <Dialog>
          <DialogTrigger asChild><Button><Plus /> Importar integração</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Importar integração</DialogTitle>
              <DialogDescription>Escolha o tipo de integração que deseja adicionar.</DialogDescription>
            </DialogHeader>
            <DialogBody className="grid gap-3">
              <Button asChild variant="outline" className="justify-start"><Link href="/installations/remote"><Plug /> Conectar MCP por URL</Link></Button>
              <Button asChild variant="outline" className="justify-start"><Link href="/endpoints/import"><Braces /> Importar OpenAPI, Swagger ou Postman</Link></Button>
            </DialogBody>
          </DialogContent>
        </Dialog>
      </PageHeader>
      <div className="mb-5 space-y-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de integração">
          {kinds.map(tab => (
            <Button key={tab.id} size="sm" variant={kind === tab.id ? 'default' : 'outline'} aria-pressed={kind === tab.id}
              onClick={() => setFilters({ tipo: tab.id, categoria: '', origem: tab.id === 'rest' ? '' : origin })}>{tab.name}</Button>
          ))}
        </div>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,12rem)_minmax(0,12rem)]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted)]" aria-hidden />
            <Input className="pl-9" type="search" aria-label="Buscar integração" placeholder="Busque por nome, provedor ou endpoint"
              value={query} onChange={event => setFilters({ q: event.target.value })} />
          </div>
          <SearchSelect aria-label="Categoria" value={category} onValueChange={value => setFilters({ categoria: value })}>
            <option value="">Todas as categorias</option>
            {categories.map(name => <option key={name} value={name}>{name}</option>)}
          </SearchSelect>
          {kind !== 'rest' && (
            <SearchSelect aria-label="Origem" value={origin} onValueChange={value => setFilters({ origem: value })}>
              <option value="">Todas as origens</option>
              {Object.entries(sourceLabels).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </SearchSelect>
          )}
        </div>
      </div>
      {activeSources.map((source, index) => source?.error && <ErrorState key={index} message={source.error} onRetry={source.reload} />)}
      {loading && !entries.length ? <SkeletonRows count={5} rowHeight={70} /> : (
        <>
          <p role="status" className="mb-2 text-xs text-[var(--muted)]">{filtered.length} {filtered.length === 1 ? 'integração' : 'integrações'}</p>
          {!filtered.length ? (
            <EmptyState icon={Store} title="Nenhuma integração encontrada" action={
              <Button variant="outline" onClick={() => setFilters({ tipo: 'all', q: '', categoria: '', origem: '' })}>Limpar filtros</Button>
            } />
          ) : (
            <>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,265px),1fr))] gap-3">
                {pager.pageItems.map(item => (
                  <li key={`${item.kind}-${item.key}`} className="flex min-w-0 flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
                    <div className="flex items-center gap-3">
                      {item.logo}
                      <div className="min-w-0">
                        <h2 className="break-words text-base font-semibold text-[var(--title)]">{item.name}</h2>
                        {item.category && <p className="text-xs text-[var(--muted)]">{item.category}</p>}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge variant="outline">{item.kind}</Badge>
                      <Badge variant={item.source === 'oficial' ? 'highlight' : 'neutral'}>{sourceLabels[item.source]}</Badge>
                      {item.installed && <Badge variant="positive">{item.kind === 'MCP' ? 'Adicionado' : 'Importada'}</Badge>}
                    </div>
                    <p className="flex-1 text-sm text-[var(--muted)]">{item.summary}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                      <span className="text-xs text-[var(--muted)]">{[item.auth, item.count != null ? `${item.count} ${item.count === 1 ? 'endpoint' : 'endpoints'}` : ''].filter(Boolean).join(' · ')}</span>
                      <Button asChild size="sm" variant="outline"><Link href={item.href} aria-label={`${item.action}: ${item.name}`}>{item.action} <ArrowRight /></Link></Button>
                    </div>
                  </li>
                ))}
              </ul>
              <DataTablePagination {...pager.pagination} />
            </>
          )}
        </>
      )}
    </div>
  );
}
