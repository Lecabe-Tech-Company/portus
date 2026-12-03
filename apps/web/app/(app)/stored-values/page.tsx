'use client';

import { SearchSelect } from '@/components/ui/search-select';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { ArrowUpRight, Braces, LockKeyhole, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { EmptyState, ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { HttpMethodBadge } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { CodeCopyField } from '@/components/ui/code-copy-field';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { DataTableSection, usePagination } from '@/components/ui/data-table';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { api, errorMessage } from '@/lib/api';
import { relativeTime, useApi } from '@/lib/hooks';
import type { StoredValueMetadata, StoredValueUsage } from '@/lib/types';

type Kind = StoredValueMetadata['kind'];

const SELECT_CLS =
  'h-8 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--title)] outline-none focus-visible:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]';

function usageToken(v: StoredValueMetadata) {
  return `{{${v.kind === 'secret' ? 'secrets' : 'variables'}.${v.name}}}`;
}

function ValueEditorModal({
  item,
  onClose,
  onSaved,
}: {
  item: StoredValueMetadata | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [kind, setKind] = useState<Kind>(item?.kind ?? 'secret');
  const [name, setName] = useState(item?.name ?? '');
  const [description, setDescription] = useState(item?.description ?? '');
  const [value, setValue] = useState(item?.kind === 'variable' ? item.value ?? '' : '');
  const [origins, setOrigins] = useState(item?.allowedOrigins.join('\n') ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    const allowedOrigins =
      kind === 'secret'
        ? origins
            .split(/[\n,]/)
            .map((x) => x.trim())
            .filter(Boolean)
        : [];
    try {
      if (item) {
        await api.patch('/stored-values/' + item.id, {
          revision: item.revision,
          description,
          allowedOrigins,
          ...(kind === 'variable' || value !== '' ? { value } : {}),
        });
      } else {
        await api.post('/stored-values', { name, kind, description, value, allowedOrigins });
      }
      setValue('');
      toast.success(item ? 'Valor atualizado.' : 'Valor criado.');
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>{item ? `Editar ${item.name}` : 'Novo Secret ou Variable'}</DialogTitle>
          <DialogDescription>
            {item
              ? 'Nome e tipo são imutáveis. Preencha o valor apenas se quiser rotacionar.'
              : 'O valor ficará disponível exclusivamente para os endpoints da sua conta.'}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <DialogBody className="grid gap-4">
            <FormField id="sv-kind" label="Tipo" required>
              <SearchSelect
                className={SELECT_CLS}
                value={kind}
                disabled={Boolean(item)}
                onValueChange={(nextValue) => {
                  setKind(nextValue as Kind);
                  setValue('');
                }}
              >
                <option value="secret">Secret — confidencial (criptografado)</option>
                <option value="variable">Variable — não confidencial</option>
              </SearchSelect>
            </FormField>

            <FormField id="sv-name" label="Nome" hint="Letras maiúsculas, números e underscore. Ex.: STRIPE_API_KEY." required>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value.toUpperCase())}
                disabled={Boolean(item)}
                maxLength={64}
                required
                autoComplete="off"
                className="code-block"
              />
            </FormField>

            {name.trim() && (
              <div className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-warm)]/40 px-3 py-2 text-[12px]">
                <span className="text-[var(--muted)]">Referência para uso em endpoints:</span>
                <CodeCopyField value={`{{${kind === 'secret' ? 'secrets' : 'variables'}.${name.trim()}}}`} />
              </div>
            )}

            <FormField id="sv-description" label="Descrição" optional hint="Nunca coloque credenciais na descrição.">
              <Textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
            </FormField>

            <FormField
              id="sv-value"
              label={kind === 'secret' ? 'Valor secreto' : 'Valor'}
              required={!item && kind === 'secret'}
              hint={
                kind === 'secret' && item
                  ? 'Deixe vazio para manter o valor atual. Preencha para rotacionar.'
                  : kind === 'variable'
                    ? 'Não use Variables para armazenar credenciais.'
                    : 'O valor nunca volta a ser exibido depois de salvo.'
              }
            >
              <Input
                type={kind === 'secret' ? 'password' : 'text'}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                autoComplete="new-password"
                maxLength={8192}
                required={!item && kind === 'secret'}
                placeholder={item && kind === 'secret' ? '••••••••' : ''}
              />
            </FormField>

            {kind === 'secret' && (
              <FormField
                id="sv-origins"
                label="Origens HTTPS autorizadas"
                required
                hint="Uma origem por linha, sem path. Ex.: https://api.stripe.com"
              >
                <Textarea
                  rows={3}
                  className="code-block"
                  value={origins}
                  onChange={(e) => setOrigins(e.target.value)}
                  required
                />
              </FormField>
            )}

            {error && <ErrorState message={error} />}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" loading={saving}>
              {item ? 'Salvar alterações' : 'Criar valor'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function WhereUsedModal({ item, onClose }: { item: StoredValueMetadata; onClose: () => void }) {
  const { data, error, loading } = useApi<StoredValueUsage[]>('/stored-values/' + item.id + '/where-used');
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Onde é usado: {item.name}</DialogTitle>
          <DialogDescription>Endpoints que referenciam este valor.</DialogDescription>
        </DialogHeader>
        <DialogBody className="grid gap-2">
          {loading && <Skeleton className="h-24 w-full" />}
          {error && <ErrorState message={error} />}
          {!loading && !error && !data?.length && (
            <p className="py-4 text-center text-[13px] text-[var(--muted)]">Nenhum endpoint utiliza este valor.</p>
          )}
          {data?.map((e) => (
            <Link
              key={e.id}
              href={`/endpoints/${e.id}`}
              className="flex items-center gap-3 rounded-[var(--radius-control)] border border-[var(--border)] px-3 py-2.5 transition-colors hover:bg-[var(--surface-muted)]"
            >
              <HttpMethodBadge method={e.method} />
              <span className="min-w-0 flex-1 text-[13px]">
                <span className="block font-medium text-[var(--title)]">{e.name}</span>
                <span className="code-block block text-[11.5px] text-[var(--muted)]">{e.slug}</span>
              </span>
              {!e.enabled && <Badge variant="neutral">Rascunho</Badge>}
              <ArrowUpRight className="size-4 text-[var(--muted)]" aria-hidden="true" />
            </Link>
          ))}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function StoredValuesPage() {
  const { data, error, loading, reload } = useApi<StoredValueMetadata[]>('/stored-values');
  const [filter, setFilter] = useState<'all' | Kind>('all');
  const [q, setQ] = useState('');
  const [editor, setEditor] = useState<StoredValueMetadata | null | undefined>(undefined);
  const [usage, setUsage] = useState<StoredValueMetadata | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const counts = useMemo(() => {
    const list = data ?? [];
    const secrets = list.filter((v) => v.kind === 'secret').length;
    return { all: list.length, secret: secrets, variable: list.length - secrets };
  }, [data]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (data ?? []).filter(
      (v) =>
        (filter === 'all' || v.kind === filter) &&
        (!term || `${v.name} ${v.description} ${v.allowedOrigins.join(' ')}`.toLowerCase().includes(term)),
    );
  }, [data, filter, q]);

  const rowsPager = usePagination(rows, {
    resetKey: `${filter}|${q}`,
    itemLabel: 'valores',
  });

  async function remove(v: StoredValueMetadata) {
    const ok = await confirmAction({
      title: `Excluir ${v.name}?`,
      description: 'A exclusão é permanente. Valores ainda em uso por endpoints não podem ser excluídos.',
      destructive: true,
      confirmLabel: 'Excluir',
    });
    if (!ok) return;
    setDeleting(v.id);
    try {
      await api.del('/stored-values/' + v.id, { revision: v.revision });
      toast.success('Valor excluído.');
      void reload();
    } catch (err) {
      toast.error(errorMessage(err));
      void reload();
    } finally {
      setDeleting(null);
    }
  }

  return (
    <>
      <PageHeader
        title="Segredos e variáveis"
        description="Reutilize valores nos seus endpoints. Os segredos ficam cifrados e ocultos para os agentes."
      >
        <Button onClick={() => setEditor(null)}>
          <Plus /> Novo valor
        </Button>
      </PageHeader>

      {error && <ErrorState message={error} onRetry={reload} />}
      {loading && <Skeleton className="h-72 w-full" />}

      {!loading && !error && (data?.length ?? 0) === 0 && (
        <EmptyState
          icon={LockKeyhole}
          title="Nenhum valor cadastrado"
          description="Cadastre credenciais criptografadas ou variáveis reutilizáveis para usar nos seus endpoints."
          action={
            <Button onClick={() => setEditor(null)}>
              <Plus /> Criar primeiro valor
            </Button>
          }
        />
      )}

      {!loading && !error && (data?.length ?? 0) > 0 && (
        <DataTableSection
          pagination={rowsPager.pagination}
          toolbar={
            <>
              <Tabs value={filter} onValueChange={(v) => setFilter(v as 'all' | Kind)}>
                <TabsList>
                  <TabsTrigger value="all">Todos ({counts.all})</TabsTrigger>
                  <TabsTrigger value="secret">Segredos ({counts.secret})</TabsTrigger>
                  <TabsTrigger value="variable">Variáveis ({counts.variable})</TabsTrigger>
                </TabsList>
              </Tabs>

              <div className="relative w-full sm:w-72">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]"
                  aria-hidden="true"
                />
                <Input
                  type="search"
                  aria-label="Buscar por nome"
                  placeholder="Buscar por nome, descrição ou origem…"
                  className="pl-8"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
            </>
          }
        >
          <Table className="max-md:[&_:is(th,td):is(:nth-child(2),:nth-child(3),:nth-child(4),:nth-child(5),:nth-child(6))]:hidden">
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Uso no endpoint</TableHead>
                <TableHead>Valor / Origens HTTPS</TableHead>
                <TableHead>Onde é usado</TableHead>
                <TableHead className="text-right">Atualizado</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rowsPager.pageItems.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="md:min-w-[180px]">
                    <div className="flex items-start gap-2.5">
                      {v.kind === 'secret' ? (
                        <LockKeyhole className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                      ) : (
                        <Braces className="mt-0.5 h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                      )}
                      <div className="min-w-0">
                        <span className="code-block block font-semibold text-[var(--title)]">{v.name}</span>
                        {v.description && (
                          <span className="line-clamp-1 block text-[12px] text-[var(--muted)]">{v.description}</span>
                        )}
                        {/* UX-01: no celular as colunas secundárias somem; a referência para copiar vem aqui. */}
                        <span className="mt-1 block md:hidden">
                          <CodeCopyField truncate={false} value={usageToken(v)} ariaLabel={`Copiar referência ${usageToken(v)}`} />
                        </span>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <Badge variant={v.kind === 'secret' ? 'info' : 'outline'}>
                      {v.kind === 'secret' ? 'Secret' : 'Variable'}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-[260px]">
                    <CodeCopyField
                      truncate={false}
                      value={usageToken(v)}
                      ariaLabel={`Copiar referência ${usageToken(v)}`}
                    />
                  </TableCell>
                  <TableCell className="max-w-xs">
                    {v.kind === 'secret' ? (
                      <div>
                        <span className="code-block block text-[12px] text-[var(--muted)]">••••••••••••</span>
                        <span className="line-clamp-1 block text-[11.5px] text-[var(--muted)]" title={v.allowedOrigins.join(', ')}>
                          {v.allowedOrigins.join(' · ') || '—'}
                        </span>
                      </div>
                    ) : (
                      <span className="code-block block truncate text-[12px] text-[var(--title)]" title={v.value}>
                        {v.value || '(vazio)'}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setUsage(v)}
                      className="cursor-pointer text-[12.5px] font-medium text-[var(--accent)] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
                    >
                      Ver endpoints
                    </button>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right text-[12px] text-[var(--muted)]">
                    {relativeTime(v.updatedAt)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <div className="inline-flex items-center gap-1">
                      <IconButton
                        size="sm"
                        aria-label={`Editar ${v.name}`}
                        onClick={() => setEditor(v)}
                      >
                        <Pencil />
                      </IconButton>
                      <IconButton
                        size="sm"
                        aria-label={`Excluir ${v.name}`}
                        loading={deleting === v.id}
                        className="hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                        onClick={() => remove(v)}
                      >
                        <Trash2 />
                      </IconButton>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
              {rows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-[13px] text-[var(--muted)]">
                    Nenhum valor encontrado com &ldquo;{q}&rdquo;.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </DataTableSection>
      )}

      {editor !== undefined && (
        <ValueEditorModal
          key={editor?.id ?? 'new'}
          item={editor}
          onClose={() => setEditor(undefined)}
          onSaved={() => {
            setEditor(undefined);
            void reload();
          }}
        />
      )}

      {usage && <WhereUsedModal item={usage} onClose={() => setUsage(null)} />}
    </>
  );
}
