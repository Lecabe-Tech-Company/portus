'use client';

import { SearchSelect } from '@/components/ui/search-select';

import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  FileUp,
  Globe,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { toast } from 'react-toastify';
import { ErrorState } from '@/components/empty-state';
import { PageHeader } from '@/components/page-header';
import { Panel, PanelHead } from '@/components/panel';
import { HttpMethodBadge } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { api, errorMessage } from '@/lib/api';
import { slugify, useApi } from '@/lib/hooks';
import { cn } from '@/lib/utils';
import type {
  ApiImportPreviewResponse,
  HttpMethod,
  ImportedOperationPreview,
  OfficialRestApi,
} from '@/lib/types';

type SourceMode = 'url' | 'document' | 'official';
const SUPPORTED_BADGES = [
  'OpenAPI 3.0 / 3.1',
  'Swagger 2.0 / Swagger UI',
  'Knuckles Scribe',
  'ReadMe',
  'Redoc',
  'Scalar',
  'RapiDoc',
  'Stoplight',
  'Mintlify',
  'Postman v2',
  'Docs HTML / Markdown (Stripe, etc.)',
];

const METHODS: (HttpMethod | 'all')[] = ['all', 'GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const SELECT_CLS =
  'h-9 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2.5 text-[13px] text-[var(--title)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]';

export default function ImportApiPage() {
  return <Suspense fallback={<PageHeader title="Importar API" />}><ImportApiRoute /></Suspense>;
}

function ImportApiRoute() {
  const preset = useSearchParams().get('preset') ?? '';
  return <ImportApiFlow key={preset} preset={preset} />;
}

function ImportApiFlow({ preset }: { preset: string }) {
  const router = useRouter();

  // Passo 1: origem
  const [sourceMode, setSourceMode] = useState<SourceMode>(preset ? 'official' : 'url');
  const [officialSlug, setOfficialSlug] = useState(preset);
  const officialApis = useApi<OfficialRestApi[]>(sourceMode === 'official' ? '/rest-endpoints/import/official' : null);
  const officialApi = officialApis.data?.find((item) => item.slug === officialSlug);
  const [url, setUrl] = useState('');
  const [showDiscoveryHeaders, setShowDiscoveryHeaders] = useState(false);
  const [discoveryHeaders, setDiscoveryHeaders] = useState<{ name: string; value: string }[]>([{ name: 'Authorization', value: '' }]);
  const [documentText, setDocumentText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [switchingSpecUrl, setSwitchingSpecUrl] = useState<string | null>(null);
  const [portalSpecs, setPortalSpecs] = useState<{ url: string; label: string }[]>([]);
  const [portalSpecSearch, setPortalSpecSearch] = useState('');
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Passo 2: revisão & commit
  const [preview, setPreview] = useState<ApiImportPreviewResponse | null>(null);
  const [serviceName, setServiceName] = useState('');
  const [serviceSlug, setServiceSlug] = useState('');
  const [serviceSlugTouched, setServiceSlugTouched] = useState(false);
  const [serviceDescription, setServiceDescription] = useState('');
  const [baseUrl, setBaseUrl] = useState('');

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [slugOverrides, setSlugOverrides] = useState<Record<string, string>>({});
  const [opSearch, setOpSearch] = useState('');
  const [opMethod, setOpMethod] = useState<HttpMethod | 'all'>('all');
  const [visibleOpsLimit, setVisibleOpsLimit] = useState(150);
  const [committing, setCommitting] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  function effectiveSlug(op: ImportedOperationPreview): string {
    return (slugOverrides[op.key] ?? op.slug).trim().toLowerCase();
  }

  function buildDiscoveryHeadersMap(): Record<string, string> {
    const hdrs: Record<string, string> = {};
    if (showDiscoveryHeaders) {
      for (const h of discoveryHeaders) {
        if (h.name.trim() && h.value.trim()) hdrs[h.name.trim()] = h.value.trim();
      }
    }
    return hdrs;
  }

  function hydratePreview(data: ApiImportPreviewResponse, preservePortalSpecs = false) {
    setCommitting(false);
    setPreview(data);
    if (data.discoveredSpecs && data.discoveredSpecs.length > 1) {
      setPortalSpecs(data.discoveredSpecs);
    } else if (!preservePortalSpecs) {
      setPortalSpecs([]);
    }
    setCommitError(null);
    setOpSearch('');
    setOpMethod('all');
    setVisibleOpsLimit(150);

    setServiceName(data.serviceSuggestion.name);
    setServiceSlug(data.serviceSuggestion.slug);
    setServiceSlugTouched(false);
    setServiceDescription(data.serviceSuggestion.description);
    setBaseUrl(data.servers[0] ?? data.serviceSuggestion.baseUrl ?? '');
    const initialSelected = new Set<string>();
    for (const op of data.operations) {
      if (op.compatible) initialSelected.add(op.key);
    }
    setSelectedKeys(initialSelected);
    setSlugOverrides({});
  }

  async function analyze(e: React.FormEvent) {
    e.preventDefault();
    setPreviewError(null);
    setAnalyzing(true);
    try {
      let body: Record<string, unknown>;
      if (sourceMode === 'url') {
        const hdrs = buildDiscoveryHeadersMap();
        body = { mode: 'url', url: url.trim(), ...(Object.keys(hdrs).length ? { headers: hdrs } : {}) };
      } else if (sourceMode === 'document') {
        body = { mode: 'document', content: documentText };
      } else {
        body = { mode: 'official', slug: officialSlug };
      }
      const res = await api.post<ApiImportPreviewResponse>('/rest-endpoints/import/preview', body);
      hydratePreview(res);
      toast.success(`${res.detectedFramework} detectado com ${res.summary.total} endpoint${res.summary.total === 1 ? '' : 's'}.`);
    } catch (err) {
      setPreviewError(errorMessage(err));
    }
    setAnalyzing(false);
  }

  async function switchPortalSpec(specUrl: string) {
    if (switchingSpecUrl || preview?.specUrl === specUrl) return;
    setSwitchingSpecUrl(specUrl);
    setCommitError(null);
    try {
      const hdrs = buildDiscoveryHeadersMap();
      const res = await api.post<ApiImportPreviewResponse>('/rest-endpoints/import/preview', {
        mode: 'url',
        url: specUrl,
        ...(Object.keys(hdrs).length ? { headers: hdrs } : {}),
      });
      hydratePreview(res, true);
      toast.success(`Carregado ${res.serviceSuggestion.name} (${res.summary.total} endpoint${res.summary.total === 1 ? '' : 's'}).`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
    setSwitchingSpecUrl(null);
  }

  function onFileSelected(file: File | null) {
    if (!file) return;
    if (file.size > 10_485_760) {
      toast.error('Arquivo excede o limite de 10 MiB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setDocumentText(String(reader.result ?? ''));
      setFileName(file.name);
      setPreviewError(null);
    };
    reader.onerror = () => toast.error('Não foi possível ler o arquivo.');
    reader.readAsText(file, 'utf-8');
  }

  const filteredOps = useMemo(() => {
    if (!preview) return [];
    const term = opSearch.trim().toLowerCase();
    return preview.operations.filter((op) => {
      if (opMethod !== 'all' && op.method !== opMethod) return false;
      if (!term) return true;
      const slug = effectiveSlug(op);
      return `${op.name} ${slug} ${op.path} ${op.description} ${op.tags.join(' ')}`.toLowerCase().includes(term);
    });
  }, [preview, opSearch, opMethod, slugOverrides]);

  const selectedOps = useMemo(() => {
    if (!preview) return [];
    return preview.operations.filter((op) => selectedKeys.has(op.key));
  }, [preview, selectedKeys]);

  // Detecta slugs duplicados dentro da seleção atual
  const duplicateSelectedSlugs = useMemo(() => {
    const counts = new Map<string, number>();
    for (const op of selectedOps) {
      const s = effectiveSlug(op);
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    const dupes = new Set<string>();
    for (const [s, count] of counts.entries()) if (count > 1) dupes.add(s);
    return dupes;
  }, [selectedOps, slugOverrides]);

  function hasConflict(op: ImportedOperationPreview): boolean {
    const cur = effectiveSlug(op);
    return duplicateSelectedSlugs.has(cur);
  }

  const conflictCount = useMemo(() => selectedOps.filter((op) => hasConflict(op)).length, [selectedOps, slugOverrides, duplicateSelectedSlugs]);

  function toggleOp(op: ImportedOperationPreview, checked: boolean) {
    if (!preview || !op.compatible) return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(op.key);
      } else {
        next.delete(op.key);
      }
      return next;
    });
  }

  function selectBatch(predicate: (op: ImportedOperationPreview) => boolean) {
    if (!preview) return;
    const next = new Set<string>();
    for (const op of preview.operations) {
      if (op.compatible && predicate(op)) next.add(op.key);
    }
    setSelectedKeys(next);
  }

  function resolveSlugConflicts() {
    if (!preview) return;
    const prefix = slugify(serviceSlug || serviceName || 'api').slice(0, 12);
    const used = new Set<string>();
    const nextOverrides = { ...slugOverrides };

    for (const op of preview.operations) {
      const cur = effectiveSlug(op);
      if (!selectedKeys.has(op.key)) continue;
      if (!hasConflict(op) && !used.has(cur)) {
        used.add(cur);
        continue;
      }
      let candidate = prefix ? `${prefix}-${cur}`.slice(0, 40).replace(/-+$/, '') : cur;
      let i = 2;
      while (used.has(candidate) || candidate === op.slug) {
        const suffix = `-${i++}`;
        candidate = `${cur.slice(0, 40 - suffix.length).replace(/-+$/, '')}${suffix}`;
      }
      nextOverrides[op.key] = candidate;
      used.add(candidate);
    }
    setSlugOverrides(nextOverrides);
    toast.success('Slugs conflitantes ajustados automaticamente.');
  }

  async function commitImport() {
    if (!preview || committing || !selectedOps.length) return;
    if (!serviceName.trim() || !serviceSlug.trim()) {
      setCommitError('Informe o nome e o slug da configuração.');
      return;
    }
    setCommitting(true);
    setCommitError(null);
    try {
      const saved = await api.post<{ id: string }>('/rest-api-definitions', {
        name: serviceName.trim(),
        slug: serviceSlug.trim().toLowerCase(),
        description: serviceDescription.trim(),
        baseUrl: baseUrl.trim(),
        docsUrl: preview.serviceSuggestion.docsUrl,
        sourceFormat: preview.serviceSuggestion.sourceFormat,
        headerFields: preview.authSchemes.flatMap(scheme => scheme.headerName
          ? [{ name: scheme.headerName, prefix: scheme.prefix }]
          : []),
        operations: selectedOps.map(op => ({
          slug: effectiveSlug(op),
          name: op.name,
          description: op.description,
          method: op.method,
          path: op.path,
          urlParams: op.urlParams,
          inputSchema: op.inputSchema,
          outputSchema: op.outputSchema,
        })),
      });
      toast.success('Configuração da API importada.');
      router.push(`/endpoints/definitions/${saved.id}`);
    } catch (err) {
      setCommitError(errorMessage(err));
      setCommitting(false);
    }
  }

  const activeStep = preview ? 2 : 1;

  return (
    <>
      <PageHeader
        title="Importar API"
        description="Use um modelo do catálogo, cole o link da documentação ou envie uma especificação JSON/YAML."
        breadcrumbs={[
          { label: 'APIs', href: '/endpoints' },
          { label: 'Importar API' },
        ]}
      >
        <Button variant="outline" asChild><Link href="/catalog/apis"><BookOpen /> Catálogo de APIs</Link></Button>
      </PageHeader>

      {/* Stepper guiado em 3 etapas */}
      <ol
        aria-label="Etapas da importação"
        className="mb-6 grid grid-cols-2 gap-2 border-b border-[var(--border)] pb-4"
      >
        {(
          [
            { n: 1, label: 'Fonte da API', sub: 'Catálogo, URL ou arquivo' },
            { n: 2, label: 'Revisar configuração', sub: 'Nome e endpoints do modelo' },
          ] as const
        ).map((s) => {
          const done = activeStep > s.n;
          const current = activeStep === s.n;
          return (
            <li
              key={s.n}
              aria-current={current ? 'step' : undefined}
              className={cn(
                'flex items-center gap-3 rounded-[var(--radius-control)] px-3 py-2 transition-colors max-sm:flex-col max-sm:gap-1 max-sm:px-1 max-sm:text-center',
                current && 'bg-[var(--surface-warm)]/70',
              )}
            >
              <span
                className={cn(
                  'grid size-6 shrink-0 place-items-center rounded-full text-[11.5px] font-semibold',
                  done
                    ? 'bg-[var(--positive-soft)] text-[var(--positive)]'
                    : current
                      ? 'bg-[var(--accent)] text-[var(--on-accent)]'
                      : 'border border-[var(--border-strong)] text-[var(--muted)]',
                )}
              >
                {done ? '✓' : s.n}
              </span>
              <span className="min-w-0">
                <span className={cn('block text-[13px] font-semibold', current ? 'text-[var(--title)]' : 'text-[var(--muted)]')}>
                  {s.label}
                </span>
                <span className="block truncate text-[11.5px] text-[var(--muted)] max-sm:hidden">{s.sub}</span>
              </span>
            </li>
          );
        })}
      </ol>

      {!preview ? (
        <form onSubmit={analyze} className="grid gap-5" noValidate>
          <Panel>
            <PanelHead
              title="1. Origem da especificação"
              description="Escolha uma API do catálogo ou importe uma especificação por link ou arquivo."
            />
            <div className="grid gap-4 py-5 sm:px-5">
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant={sourceMode === 'official' ? 'default' : 'outline'} onClick={() => {
                  setSourceMode('official');
                  setPreviewError(null);
                }}>
                  APIs oficiais
                </Button>
                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('url');
                    setPreviewError(null);
                  }}
                  className={cn(
                    'inline-flex h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border px-3.5 text-[13px] font-medium transition-colors',
                    sourceMode === 'url'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)]',
                  )}
                >
                  <Globe className="h-4 w-4" aria-hidden="true" />
                  Por link (auto-descoberta)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSourceMode('document');
                    setPreviewError(null);
                  }}
                  className={cn(
                    'inline-flex h-9 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border px-3.5 text-[13px] font-medium transition-colors',
                    sourceMode === 'document'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)]',
                  )}
                >
                  <FileUp className="h-4 w-4" aria-hidden="true" />
                  Colar ou enviar arquivo (JSON/YAML)
                </button>
              </div>

              {sourceMode !== 'official' && <div className="flex flex-wrap items-center gap-1.5 max-sm:hidden">
                <span className="text-[11.5px] text-[var(--muted)]">Compatível com:</span>
                {SUPPORTED_BADGES.map((label) => (
                  <Badge key={label} variant="outline">
                    {label}
                  </Badge>
                ))}
              </div>}
              {/* UX-01: no celular, a lista de formatos fica a um toque, sem ocupar a tela. */}
              {sourceMode !== 'official' && <details className="group sm:hidden">
                <summary className="cursor-pointer text-[12px] text-[var(--muted)] hover:text-[var(--title)]">Compatível com {SUPPORTED_BADGES.length} formatos (OpenAPI, Swagger, Postman…)</summary>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {SUPPORTED_BADGES.map((label) => <Badge key={label} variant="outline">{label}</Badge>)}
                </div>
              </details>}

              {sourceMode === 'official' ? (
                <div className="grid gap-3">
                  <FormField id="official-api" label="API oficial" required>
                    <SearchSelect id="official-api" value={officialSlug} onValueChange={setOfficialSlug} disabled={officialApis.loading}>
                      {(officialApis.data ?? []).map((item) => <option key={item.slug} value={item.slug}>{item.name}</option>)}
                    </SearchSelect>
                  </FormField>
                  {officialApis.error && <ErrorState message={officialApis.error} onRetry={officialApis.reload} />}
                  {officialSlug && officialApis.data && !officialApi && <ErrorState message="Esta API não foi encontrada no catálogo. Escolha outra API." />}
                  {officialApi && <div className="grid gap-2 text-sm text-[var(--muted)]">
                    <p>{officialApi.setup}</p>
                    <a href={officialApi.docsUrl} target="_blank" rel="noreferrer" className="w-fit text-[var(--accent)] underline">Documentação do fornecedor</a>
                  </div>}
                </div>
              ) : sourceMode === 'url' ? (
                <div className="grid gap-4">
                  <FormField
                    id="import-url"
                    label="Link da API ou da documentação"
                    required
                    hint="URL raiz da API, o portal /docs ou o arquivo da especificação (/openapi.json, /docs.openapi, /swagger.json)."
                  >
                    <Input
                      className="code-block"
                      placeholder="https://api.suaempresa.com/docs"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                    />
                  </FormField>

                  <div className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)] p-3">
                    <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-[var(--title)]">
                      <Checkbox checked={showDiscoveryHeaders} onCheckedChange={(v) => setShowDiscoveryHeaders(Boolean(v))} />
                      A documentação exige autenticação? (enviar cabeçalhos apenas para leitura da spec)
                    </label>
                    {showDiscoveryHeaders && (
                      <div className="mt-3 grid gap-2">
                        {discoveryHeaders.map((h, i) => (
                          <div key={i} className="grid gap-2 sm:grid-cols-[200px_1fr_auto]">
                            <Input
                              className="code-block"
                              placeholder="Authorization"
                              value={h.name}
                              onChange={(e) =>
                                setDiscoveryHeaders((prev) => prev.map((row, idx) => (idx === i ? { ...row, name: e.target.value } : row)))
                              }
                            />
                            <Input
                              type="password"
                              placeholder="Bearer seu_token..."
                              value={h.value}
                              onChange={(e) =>
                                setDiscoveryHeaders((prev) => prev.map((row, idx) => (idx === i ? { ...row, value: e.target.value } : row)))
                              }
                            />
                            <IconButton
                              type="button"
                              aria-label="Remover cabeçalho"
                              onClick={() => setDiscoveryHeaders((prev) => prev.filter((_, idx) => idx !== i))}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </IconButton>
                          </div>
                        ))}
                        <div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setDiscoveryHeaders((prev) => [...prev, { name: '', value: '' }])}
                          >
                            <Plus /> Adicionar cabeçalho
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="grid gap-4">
                  <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-control)] border border-dashed border-[var(--border)] bg-[var(--surface-footer)] px-4 py-3">
                    <FileUp className="h-4 w-4 text-[var(--muted)]" aria-hidden="true" />
                    <span className="min-w-0 flex-1 text-[12.5px] text-[var(--text)]">
                      {fileName ? (
                        <>
                          Arquivo carregado: <strong className="text-[var(--title)]">{fileName}</strong>
                        </>
                      ) : (
                        'Selecione um arquivo .json, .yaml ou .yml (máx. 10 MiB) ou cole o conteúdo abaixo.'
                      )}
                    </span>
                    <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3 text-[12.5px] font-medium text-[var(--title)] transition-colors hover:bg-[var(--surface-muted)]">
                      Escolher arquivo
                      <input
                        type="file"
                        accept=".json,.yaml,.yml,application/json,application/x-yaml,text/yaml"
                        className="sr-only"
                        onChange={(e) => onFileSelected(e.target.files?.[0] ?? null)}
                      />
                    </label>
                  </div>

                  <FormField
                    id="import-doc"
                    label="Especificação OpenAPI 3.x, Swagger 2.0 ou Postman Collection v2"
                    required
                    hint="Suporta JSON e YAML. Referências externas ($ref remoto) são bloqueadas por segurança."
                  >
                    <Textarea
                      rows={12}
                      spellCheck={false}
                      className="code-block text-[12px]"
                      placeholder={'openapi: 3.0.3\ninfo:\n  title: Minha API\n  version: 1.0.0\nservers:\n  - url: https://api.exemplo.com/v1\npaths:\n  /pedidos:\n    get:\n      summary: Listar pedidos'}
                      value={documentText}
                      onChange={(e) => setDocumentText(e.target.value)}
                    />
                  </FormField>
                </div>
              )}

              {previewError && <ErrorState message={previewError} />}

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button
                  type="submit"
                  size="lg"
                  loading={analyzing}
                  disabled={sourceMode === 'official' ? !officialApi : sourceMode === 'url' ? !url.trim() : !documentText.trim()}
                >
                  <Sparkles /> {analyzing ? 'Analisando API…' : 'Analisar e pré-visualizar'}
                </Button>
              </div>
            </div>
          </Panel>
        </form>
      ) : (
        <div className="grid gap-5">
          {/* Banner de detecção */}
          <div className="flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-4 py-3 text-[13px]">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-[var(--title)]">{preview.detectedFramework}</span>
                <Badge variant="outline">
                  {preview.summary.compatible} compatíve{preview.summary.compatible === 1 ? 'l' : 'is'}
                </Badge>
                {preview.summary.incompatible > 0 && (
                  <Badge variant="neutral">
                    {preview.summary.incompatible} incompatíve{preview.summary.incompatible === 1 ? 'l' : 'is'}
                  </Badge>
                )}
              </div>
              {preview.specUrl && (
                <p className="code-block mt-0.5 truncate text-[11.5px] text-[var(--muted)]">Spec: {preview.specUrl}</p>
              )}
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => setPreview(null)}>
              <ArrowLeft /> Trocar origem
            </Button>
          </div>

          {portalSpecs.length > 1 && (
            <div className="grid gap-2.5 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[12.5px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-[var(--title)]">
                  {preview.detectedFormat === 'docs'
                    ? `Este portal possui ${portalSpecs.length} seções de API — clique em uma seção para importar todos os endpoints dela:`
                    : `Este portal publica ${portalSpecs.length} especificações OpenAPI:`}
                </span>
                {portalSpecs.length > 8 && (
                  <div className="relative w-full sm:w-64">
                    <Search
                      className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]"
                      aria-hidden="true"
                    />
                    <Input
                      type="search"
                      placeholder="Filtrar seções/APIs (ex.: Customers)"
                      className="h-8 pl-8 text-[12px]"
                      value={portalSpecSearch}
                      onChange={(e) => setPortalSpecSearch(e.target.value)}
                    />
                  </div>
                )}
              </div>
              <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
                {portalSpecs
                  .filter(
                    (spec) =>
                      !portalSpecSearch.trim() ||
                      `${spec.label} ${spec.url}`.toLowerCase().includes(portalSpecSearch.trim().toLowerCase()),
                  )
                  .map((spec) => {
                    const active = preview.specUrl === spec.url;
                    const loadingThis = switchingSpecUrl === spec.url;
                    return (
                      <button
                        key={spec.url}
                        type="button"
                        disabled={Boolean(switchingSpecUrl)}
                        onClick={() => switchPortalSpec(spec.url)}
                        className={cn(
                          'code-block inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors disabled:opacity-60',
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                            : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)]',
                        )}
                      >
                        {loadingThis ? 'Carregando…' : spec.label}
                      </button>
                    );
                  })}
              </div>
            </div>
          )}

          {preview.warnings.length > 0 && (
            <div className="rounded-[var(--radius-card)] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-4 py-3 text-[12.5px] text-[var(--warning)]">
              <p className="mb-1 flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" /> Avisos da análise
              </p>
              <ul className="list-disc space-y-0.5 pl-5">
                {preview.warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <Panel>
            <PanelHead title="Configuração da API" description="A autenticação e a URL de cada conta são configuradas ao criar uma instância." />
            <div className="grid gap-4 p-5 sm:grid-cols-2">
              <FormField id="imp-svc-name" label="Nome da configuração" required>
                <Input value={serviceName} onChange={e => {
                  setServiceName(e.target.value);
                  if (!serviceSlugTouched) setServiceSlug(slugify(e.target.value));
                }} />
              </FormField>
              <FormField id="imp-svc-slug" label="Slug da configuração" required>
                <Input value={serviceSlug} onChange={e => {
                  setServiceSlugTouched(true);
                  setServiceSlug(e.target.value.toLowerCase());
                }} />
              </FormField>
              <FormField id="imp-svc-desc" label="Descrição" optional>
                <Input value={serviceDescription} onChange={e => setServiceDescription(e.target.value)} />
              </FormField>
              <FormField id="imp-base-url" label="URL base sugerida" optional>
                <Input placeholder="https://api.empresa.com/v1" value={baseUrl} onChange={e => setBaseUrl(e.target.value)} />
              </FormField>
              {preview.servers.length > 1 && (
                <FormField id="imp-server-pick" label="Servidores da especificação" optional>
                  <SearchSelect className={SELECT_CLS} value={baseUrl} onValueChange={setBaseUrl}>
                    {preview.servers.map(server => <option key={server} value={server}>{server}</option>)}
                  </SearchSelect>
                </FormField>
              )}
            </div>
          </Panel>

          {/* Checklist de endpoints */}
          <Panel>
            <PanelHead
              title={`4. Endpoints para importar (${selectedOps.length} de ${preview.summary.compatible} compatíveis)`}
              description="Revise os endpoints detectados, ajuste slugs se necessário e selecione o que deseja criar — sem limite de quantidade."
            >
              {conflictCount > 0 && (
                <Button type="button" variant="outline" size="sm" onClick={resolveSlugConflicts}>
                  <Wand2 /> Resolver {conflictCount} conflito{conflictCount === 1 ? '' : 's'}
                </Button>
              )}
              <Button type="button" variant="outline" size="sm" onClick={() => selectBatch((op) => op.method === 'GET')}>
                Só GET
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => selectBatch(() => true)}>
                Selecionar compatíveis
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={() => setSelectedKeys(new Set())}>
                Limpar
              </Button>
            </PanelHead>
            <div className="grid gap-3 p-5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-72">
                  <Search
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--placeholder)]"
                    aria-hidden="true"
                  />
                  <Input
                    type="search"
                    placeholder="Filtrar por path, nome, slug ou tag"
                    className="pl-8"
                    value={opSearch}
                    onChange={(e) => {
                      setOpSearch(e.target.value);
                      setVisibleOpsLimit(150);
                    }}
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {METHODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setOpMethod(m);
                        setVisibleOpsLimit(150);
                      }}
                      className={cn(
                        'h-8 cursor-pointer rounded-full border px-2.5 text-[12px] font-medium transition-colors',
                        opMethod === m
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)]',
                      )}
                    >
                      {m === 'all' ? 'Todos' : m}
                    </button>
                  ))}
                </div>
              </div>

              <ul className="max-h-[480px] divide-y divide-[var(--border)] overflow-y-auto rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)]">
                {filteredOps.slice(0, visibleOpsLimit).map((op) => {
                  const checked = selectedKeys.has(op.key);
                  const curSlug = effectiveSlug(op);
                  const conflict = checked && hasConflict(op);
                  return (
                    <li key={op.key} className={cn('px-3.5 py-3', !op.compatible && 'bg-[var(--surface-footer)]/60 opacity-75')}>
                      <div className="flex flex-wrap items-start gap-3">
                        <Checkbox
                          className="mt-1"
                          aria-label={`Selecionar ${op.method} ${op.path}`}
                          checked={checked}
                          disabled={!op.compatible || committing}
                          onCheckedChange={(v) => toggleOp(op, Boolean(v))}
                        />
                        <HttpMethodBadge method={op.method} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="code-block break-all text-[12.5px] font-medium text-[var(--title)]">{op.path}</span>
                            <span className="text-[12.5px] text-[var(--text)]">{op.name}</span>
                            {!op.compatible && <Badge variant="neutral">Incompatível</Badge>}
                            {op.urlParams.length > 0 && <Badge variant="outline">{op.urlParams.length} params</Badge>}
                            {op.inputSchema && <Badge variant="outline">input</Badge>}
                            {op.outputSchema && <Badge variant="outline">output</Badge>}
                            {op.tags.slice(0, 2).map((t) => (
                              <Badge key={t} variant="neutral">
                                {t}
                              </Badge>
                            ))}
                          </div>
                          {op.description && <p className="mt-0.5 line-clamp-1 text-[12px] text-[var(--muted)]">{op.description}</p>}
                          {op.incompatibleReason && (
                            <p className="mt-1 text-[11.5px] text-[var(--warning)]">{op.incompatibleReason}</p>
                          )}
                          {op.warnings.length > 0 && (
                            <p className="mt-1 text-[11.5px] text-[var(--muted)]">{op.warnings.join(' ')}</p>
                          )}
                        </div>
                        {op.compatible && (
                          <div className="w-full sm:w-52">
                            <Input
                              aria-label={`Slug para ${op.name}`}
                              disabled={committing}
                              className={cn(
                                'code-block h-8 text-[12px]',
                                conflict && 'border-[var(--danger)] focus-visible:ring-[var(--danger)]/25',
                              )}
                              value={curSlug}
                              onChange={(e) => {
                                const val = e.target.value.toLowerCase();
                                setSlugOverrides((prev) => ({ ...prev, [op.key]: val }));
                              }}
                            />
                            {conflict && (
                              <p className="mt-0.5 text-[11px] text-[var(--danger)]">Slug já existe ou duplicado</p>
                            )}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
                {filteredOps.length > visibleOpsLimit && (
                  <li className="flex flex-wrap items-center justify-between gap-2 bg-[var(--surface-footer)]/60 px-4 py-3 text-[12.5px] text-[var(--muted)]">
                    <span>
                      Exibindo <strong className="text-[var(--title)]">{visibleOpsLimit}</strong> de{' '}
                      <strong className="text-[var(--title)]">{filteredOps.length}</strong> endpoints filtrados.
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => setVisibleOpsLimit((n) => n + 150)}
                      >
                        Mostrar +150
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setVisibleOpsLimit(filteredOps.length)}
                      >
                        Mostrar todos ({filteredOps.length})
                      </Button>
                    </div>
                  </li>
                )}
                {!filteredOps.length && (
                  <li className="px-4 py-8 text-center text-[13px] text-[var(--muted)]">Nenhum endpoint encontrado com esse filtro.</li>
                )}
              </ul>
            </div>
          </Panel>

          {commitError && <ErrorState message={commitError} />}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] px-5 py-4">
            <p className="text-[13px] text-[var(--text)]">
              <strong className="text-[var(--title)]">{selectedOps.length}</strong> endpoint{selectedOps.length === 1 ? '' : 's'} na configuração.
            </p>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" disabled={committing} onClick={() => setPreview(null)}>
                Voltar
              </Button>
              <Button
                type="button"
                size="lg"
                loading={committing}
                disabled={!selectedOps.length || conflictCount > 0}
                onClick={commitImport}
              >
                Importar configuração
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
