'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { BookOpen, Check, Download, Globe, Package, Search, Trash2, Webhook } from 'lucide-react';
import { toast } from 'react-toastify';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Panel } from '@/components/panel';
import { TRANSPORT_LABEL } from '@/components/status';
import { TemplateDialog } from '@/components/template-form';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { api, errorMessage } from '@/lib/api';
import { useMe } from '@/lib/auth';
import { formatDate, useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import type { InstallationSummary, Template } from '@/lib/types';

type Owned = 'all' | 'installed' | 'available';
const OWNED_LABEL: Record<Owned, string> = { all: 'Todos', installed: 'Instalados', available: 'Não instalados' };

/** Instalação do usuário que usa este template (mesmo id ou outra versão do mesmo slug). */
function installedOf(installs: InstallationSummary[] | null | undefined, t: Template) {
  return installs?.find((i) => i.template && (i.template.id === t.id || i.template.slug === t.slug)) ?? null;
}

function TemplateCard({
  t,
  installed,
  deleting,
  onDelete,
}: {
  t: Template;
  installed: InstallationSummary | null;
  deleting?: boolean;
  onDelete?: (t: Template) => void;
}) {
  const builtin = t.transport === 'builtin';
  const Icon = builtin ? Webhook : t.transport === 'stdio' ? Package : Globe;
  const required = t.configSchema.filter((c) => c.required).length;
  return (
    <Panel className={cn('flex flex-col', builtin && 'border-[var(--accent)]/40')}>
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-start gap-3">
          <span
            className={cn(
              'grid h-9 w-9 shrink-0 place-items-center rounded-lg border',
              builtin ? 'border-[var(--accent)]/30 bg-[var(--accent-soft)] text-[var(--accent-strong)]' : 'border-[var(--border)] text-[var(--title)]',
            )}
          >
            <Icon className="h-4 w-4" aria-hidden="true" strokeWidth={1.75} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-[14.5px] font-semibold text-[var(--title)]">
              <span className="truncate">{t.name}</span>
              {installed && (
                <Badge variant="positive" className="shrink-0 gap-1">
                  <Check className="h-3 w-3" aria-hidden="true" strokeWidth={2.5} /> Instalado
                </Badge>
              )}
            </p>
            <p className="code-block truncate text-[11.5px] text-[var(--muted)]">
              {builtin ? 'nativo · REST via MCP' : (t.packageRef ?? t.url)}
            </p>
          </div>
          {onDelete && (
            <IconButton
              size="sm"
              aria-label={`Excluir ${t.name}`}
              title="Excluir do catálogo"
              className="shrink-0 text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-destructive"
              loading={deleting}
              onClick={() => onDelete(t)}
            >
              <Trash2 aria-hidden="true" />
            </IconButton>
          )}
        </div>
        <p className="mt-3 line-clamp-3 flex-1 text-[13px] leading-5 text-[var(--muted)]">{t.description || 'Sem descrição.'}</p>
        <div className="mt-4 flex flex-wrap gap-1.5">
          <Badge variant={builtin ? 'info' : 'outline'}>{TRANSPORT_LABEL[t.transport]}</Badge>
          {builtin && <Badge variant="outline">REST</Badge>}
          {t.upstreamAuth === 'oauth' && <Badge variant="info">OAuth</Badge>}
          {required > 0 && <Badge variant="warning">{required} obrigatório{required > 1 ? 's' : ''}</Badge>}
          {t.visibility === 'private' && <Badge variant="neutral">Privado</Badge>}
          {t.status === 'pending' && <Badge variant="warning">Em revisão</Badge>}
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-[var(--border)] bg-[var(--surface-footer)] px-5 py-3">
        <span className="flex items-center gap-1 text-[12px] text-[var(--muted)]">
          <Download className="h-3.5 w-3.5" aria-hidden="true" /> {t.installCount}
          {builtin ? <span className="ml-2 truncate font-medium text-[var(--accent-strong)]">Oficial Plugway</span> : t.author && <span className="ml-2 truncate">por {t.author.name}</span>}
        </span>
        {installed ? (
          <span className="flex gap-1.5">
            <Button asChild size="sm" variant="ghost">
              <Link href={`/installations/new?template=${t.id}`} title="Instalar de novo, com outra configuração">Outra</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={`/installations/${installed.id}`}>Abrir</Link>
            </Button>
          </span>
        ) : (
          <Button asChild size="sm">
            <Link href={`/installations/new?template=${t.id}`}>Instalar</Link>
          </Button>
        )}
      </div>
    </Panel>
  );
}

const STATUS = { pending: ['warning', 'Em revisão'], approved: ['positive', 'Aprovado'], rejected: ['destructive', 'Recusado'] } as const;

export default function CatalogPage() {
  const me = useMe();
  const catalog = useApi<Template[]>('/catalog');
  const mine = useApi<Template[]>('/templates/mine');
  const installs = useApi<InstallationSummary[]>('/installations');
  const [category, setCategory] = useState<string | null>(null);
  const [owned, setOwned] = useState<Owned>('all');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | 'builtin' | 'stdio' | 'remote'>('all');
  const [dialog, setDialog] = useState<{ base: Template | null } | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const canDelete = me.role === 'admin' && me.mfaEnabled;

  async function removeTemplate(t: Template) {
    const desc =
      t.installCount > 0
        ? `Este MCP será removido do catálogo e ${t.installCount} ${t.installCount === 1 ? 'instalação ativa será removida e desconectada' : 'instalações ativas serão removidas e desconectadas'}. Essa ação não pode ser desfeita.`
        : 'Este MCP será removido permanentemente do catálogo. Essa ação não pode ser desfeita.';
    const ok = await confirmAction({ title: `Excluir ${t.name}?`, description: desc, destructive: true, confirmLabel: 'Excluir' });
    if (!ok) return;
    setDeletingId(t.id);
    try {
      await api.del(`/admin/templates/${t.id}`);
      toast.success('MCP excluído do catálogo.');
      await Promise.all([catalog.reload(), mine.reload(), installs.reload()]);
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setDeletingId(null);
  }

  const withInstall = useMemo(
    () => (catalog.data ?? []).map((t) => ({ t, installed: installedOf(installs.data, t) })),
    [catalog.data, installs.data],
  );
  const ownedCount = useMemo(() => {
    const installed = withInstall.filter((x) => x.installed).length;
    return { all: withInstall.length, installed, available: withInstall.length - installed };
  }, [withInstall]);

  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { t } of withInstall) counts.set(t.category, (counts.get(t.category) ?? 0) + 1);
    return [...counts].sort(([a], [b]) => a.localeCompare(b, 'pt-BR'));
  }, [withInstall]);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return withInstall.filter(
      ({ t, installed }) =>
        (category === null || t.category === category) &&
        (owned === 'all' || (owned === 'installed') === Boolean(installed)) &&
        (kind === 'all' ||
          (kind === 'builtin'
            ? t.transport === 'builtin'
            : kind === 'stdio'
              ? t.transport === 'stdio'
              : t.transport === 'http' || t.transport === 'sse')) &&
        (!s || `${t.name} ${t.slug} ${t.description} ${t.packageRef ?? ''}`.toLowerCase().includes(s)),
    );
  }, [withInstall, q, kind, owned, category]);
  const filtering = category !== null || Boolean(q) || owned !== 'all' || kind !== 'all';

  return (
    <>
      <PageHeader title="Catálogo" description="Tools oficiais do Plugway e MCPs revisados pela equipe e pela comunidade.">
        <Button variant="outline" asChild>
          <Link href="/installations/new?source=remote">Conectar por URL</Link>
        </Button>
        <Button onClick={() => setDialog({ base: null })}>Enviar MCP</Button>
      </PageHeader>

      <Tabs defaultValue="all">
        <TabsList>
          <TabsTrigger value="all">Catálogo</TabsTrigger>
          <TabsTrigger value="mine">Meus envios{mine.data?.length ? ` (${mine.data.length})` : ''}</TabsTrigger>
        </TabsList>

        <TabsContent value="all" className="mt-5">
          <div className="grid items-start gap-5 md:grid-cols-[11rem_minmax(0,1fr)]">
            <nav aria-label="Categorias" className="grid gap-1 rounded-lg border border-[var(--border)] p-2">
              <h2 className="px-2 py-1 text-sm font-semibold">Categorias</h2>
              {([[null, withInstall.length], ...categories] as [string | null, number][]).map(([name, count]) => (
                <button key={name ?? ''} type="button" aria-pressed={category === name} onClick={() => setCategory(name)}
                  className={cn('flex items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-sm', category === name && 'bg-[var(--accent-soft)] text-[var(--accent-strong)]')}>
                  <span className="break-words min-w-0">{name ?? 'Todas'}</span><span className="tabular-nums">{count}</span>
                </button>
              ))}
            </nav>
            <div className="min-w-0">
              <div className="mb-5 flex flex-wrap gap-2">
                <div className="relative min-w-60 flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]" aria-hidden="true" />
                  <Input aria-label="Buscar MCP" placeholder="Buscar por nome, pacote ou descrição" className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} />
                </div>
                <select aria-label="Tipo" className="h-8 rounded-[var(--radius-control)] border border-[var(--border)] bg-white px-2 text-[13px]" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)}>
                  <option value="all">Todos os tipos</option>
                  <option value="builtin">Tools do Plugway</option>
                  <option value="stdio">Pacotes</option>
                  <option value="remote">Remotos</option>
                </select>
                <div role="radiogroup" aria-label="Filtrar por instalação" className="flex h-8 rounded-[var(--radius-control)] border border-[var(--border)] bg-white p-0.5">
                  {(Object.keys(OWNED_LABEL) as Owned[]).map((o) => (
                    <button
                      key={o}
                      type="button"
                      role="radio"
                      aria-checked={owned === o}
                      onClick={() => setOwned(o)}
                      className={cn(
                        'cursor-pointer rounded-[calc(var(--radius-control)-2px)] px-2.5 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]',
                        owned === o ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]' : 'text-[var(--text)] hover:bg-[var(--surface-muted)]',
                      )}
                    >
                      {OWNED_LABEL[o]} <span className="tabular text-[var(--muted)]">{ownedCount[o]}</span>
                    </button>
                  ))}
                </div>
              </div>
              {catalog.error && <ErrorState message={catalog.error} onRetry={catalog.reload} />}
              {catalog.loading && (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-52" />)}
                </div>
              )}
              {catalog.data && !list.length && (
                <Panel>
                  <EmptyState
                    icon={BookOpen}
                    title={filtering ? 'Nada encontrado' : 'Catálogo vazio'}
                    description={filtering ? 'Mude os filtros ou envie o MCP que você procura.' : 'Envie o primeiro MCP para começar.'}
                    action={
                      filtering ? (
                        <Button variant="outline" onClick={() => { setCategory(null); setQ(''); setOwned('all'); setKind('all'); }}>Limpar filtros</Button>
                      ) : (
                        <Button onClick={() => setDialog({ base: null })}>Enviar MCP</Button>
                      )
                    }
                  />
                </Panel>
              )}
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {list.map(({ t, installed }) => (
                  <TemplateCard
                    key={t.id}
                    t={t}
                    installed={installed}
                    deleting={deletingId === t.id}
                    onDelete={canDelete && t.transport !== 'builtin' ? removeTemplate : undefined}
                  />
                ))}
              </div>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="mine" className="mt-5">
          {mine.data && !mine.data.length && (
            <Panel>
              <EmptyState icon={Package} title="Nenhum envio" description="MCPs que você enviar aparecem aqui com o status da revisão." />
            </Panel>
          )}
          {mine.data && mine.data.length > 0 && (
            <Panel>
              <ul className="divide-y divide-[var(--border)]">
                {mine.data.map((t) => {
                  const [tone, label] = STATUS[t.status];
                  return (
                    <li key={t.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] font-medium text-[var(--title)]">{t.name}</p>
                        <p className="code-block truncate text-[11.5px] text-[var(--muted)]">{t.packageRef ?? t.url}</p>
                        {t.reviewNote && <p className="mt-1 text-[12.5px] text-[var(--text)]">Nota da revisão: {t.reviewNote}</p>}
                      </div>
                      <span className="text-[12px] text-[var(--placeholder)]">{formatDate(t.createdAt)}</span>
                      <StatusBadge tone={tone} label={label} />
                      <Button size="sm" variant="outline" onClick={() => setDialog({ base: t })}>Nova versão</Button>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}
        </TabsContent>
      </Tabs>

      {dialog && (
        <TemplateDialog
          key={dialog.base?.id ?? 'new'}
          open
          base={dialog.base}
          onOpenChange={(v) => !v && setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void catalog.reload();
            void mine.reload();
          }}
        />
      )}
    </>
  );
}
