'use client';

import { SearchSelect } from '@/components/ui/search-select';

import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  FileUp,
  Globe,
  Layers,
  Loader2,
  Lock,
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
  ApiImportJobProgress,
  ApiImportJobStartResponse,
  ApiImportPreviewResponse,
  HttpMethod,
  ImportedOperationPreview,
  OfficialRestApi,
  RestServiceSummary,
} from '@/lib/types';

type SourceMode = 'url' | 'document' | 'official';
type ServiceMode = 'create' | 'existing' | 'none';

interface HeaderRow {
  name: string;
  value: string;
  secret: boolean;
  placeholder?: string;
}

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
  const servicesApi = useApi<RestServiceSummary[]>('/rest-services');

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
  const [serviceMode, setServiceMode] = useState<ServiceMode>('create');
  const [existingServiceId, setExistingServiceId] = useState('');
  const [serviceName, setServiceName] = useState('');
  const [serviceSlug, setServiceSlug] = useState('');
  const [serviceSlugTouched, setServiceSlugTouched] = useState(false);
  const [serviceDescription, setServiceDescription] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [draftMode, setDraftMode] = useState(true); // RN-EVO-073: rascunho por padrão
  const [sharedHeaders, setSharedHeaders] = useState<HeaderRow[]>([]);

  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [slugOverrides, setSlugOverrides] = useState<Record<string, string>>({});
  const [opSearch, setOpSearch] = useState('');
  const [opMethod, setOpMethod] = useState<HttpMethod | 'all'>('all');
  const [visibleOpsLimit, setVisibleOpsLimit] = useState(150);
  const [committing, setCommitting] = useState(false);
  const [importJob, setImportJob] = useState<ApiImportJobProgress | null>(null);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [serverConflictSlugs, setServerConflictSlugs] = useState<Set<string>>(new Set());
  const eventSourceRef = useRef<EventSource | null>(null);

  function closeImportStream() {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  }

  useEffect(() => {
    return () => closeImportStream();
  }, []);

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
    closeImportStream();
    setImportJob(null);
    setCommitting(false);
    setPreview(data);
    if (data.discoveredSpecs && data.discoveredSpecs.length > 1) {
      setPortalSpecs(data.discoveredSpecs);
    } else if (!preservePortalSpecs) {
      setPortalSpecs([]);
    }
    setCommitError(null);
    setServerConflictSlugs(new Set());
    setOpSearch('');
    setOpMethod('all');
    setVisibleOpsLimit(150);

    if (data.matchedService) {
      setServiceMode('existing');
      setExistingServiceId(data.matchedService.id);
    } else {
      setServiceMode('create');
      setExistingServiceId((servicesApi.data ?? [])[0]?.id ?? '');
    }

    setServiceName(data.serviceSuggestion.name);
    setServiceSlug(data.serviceSuggestion.slug);
    setServiceSlugTouched(false);
    setServiceDescription(data.serviceSuggestion.description);
    setBaseUrl(data.servers[0] ?? data.serviceSuggestion.baseUrl ?? '');
    setDraftMode(true);

    // Pré-popular cabeçalhos sugeridos pelos esquemas de auth (sempre com valor vazio e secret: true)
    const headerRows: HeaderRow[] = [];
    const seenHeader = new Set<string>();
    for (const scheme of data.authSchemes) {
      if (!scheme.headerName) continue;
      const lower = scheme.headerName.toLowerCase();
      if (seenHeader.has(lower)) continue;
      seenHeader.add(lower);
      headerRows.push({
        name: scheme.headerName,
        value: '',
        secret: true,
        placeholder: scheme.prefix ? `${scheme.prefix}seu_token_aqui` : 'Valor da chave/token',
      });
    }
    setSharedHeaders(headerRows);

    // Pré-selecionar todos os endpoints compatíveis sem conflito de slug (sem limite fixo)
    const initialSelected = new Set<string>();
    for (const op of data.operations) {
      if (op.compatible && !op.slugConflict) initialSelected.add(op.key);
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
    const unchangedExistingConflict = op.slugConflict && cur === op.slug;
    return unchangedExistingConflict || serverConflictSlugs.has(cur) || duplicateSelectedSlugs.has(cur);
  }

  const conflictCount = useMemo(() => selectedOps.filter((op) => hasConflict(op)).length, [selectedOps, slugOverrides, serverConflictSlugs, duplicateSelectedSlugs]);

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
      while (used.has(candidate) || candidate === op.slug || serverConflictSlugs.has(candidate)) {
        const suffix = `-${i++}`;
        candidate = `${cur.slice(0, 40 - suffix.length).replace(/-+$/, '')}${suffix}`;
      }
      nextOverrides[op.key] = candidate;
      used.add(candidate);
    }
    setSlugOverrides(nextOverrides);
    setServerConflictSlugs(new Set());
    toast.success('Slugs conflitantes ajustados automaticamente.');
  }

  function handleJobTerminal(data: ApiImportJobProgress) {
    closeImportStream();
    setImportJob(data);
    setCommitting(false);

    if (Array.isArray(data.conflicts) && data.conflicts.length) {
      setServerConflictSlugs(new Set(data.conflicts));
    }

    if (data.status === 'completed') {
      const failed = data.failedCount ?? 0;
      if (failed > 0) {
        toast.warn(
          `${data.created} endpoint${data.created === 1 ? '' : 's'} importado${data.created === 1 ? '' : 's'}, ${failed} ignorado${failed === 1 ? '' : 's'} com erro.`,
        );
      } else {
        toast.success(
          `${data.created} endpoint${data.created === 1 ? '' : 's'} importado${data.created === 1 ? '' : 's'}${data.service ? ` no serviço "${data.service.name}"` : ''}!`,
        );
      }
    } else if (data.status === 'failed') {
      const msg = data.error || 'Não foi possível concluir a importação.';
      setCommitError(msg);
      toast.error(msg);
    }
  }

  function subscribeToImportJob(jobId: string) {
    closeImportStream();
    const es = new EventSource(`/api/rest-endpoints/import/jobs/${encodeURIComponent(jobId)}/stream`);
    eventSourceRef.current = es;

    const parsePayload = (ev: MessageEvent): ApiImportJobProgress | null => {
      try {
        return JSON.parse(String(ev.data)) as ApiImportJobProgress;
      } catch {
        return null;
      }
    };

    es.addEventListener('progress', (ev) => {
      const data = parsePayload(ev as MessageEvent);
      if (data) setImportJob(data);
    });

    es.addEventListener('completed', (ev) => {
      const data = parsePayload(ev as MessageEvent);
      if (data) handleJobTerminal(data);
    });

    es.addEventListener('failed', (ev) => {
      const data = parsePayload(ev as MessageEvent);
      if (data) handleJobTerminal(data);
    });

    es.onerror = () => {
      // Caso o proxy reinicie a conexão SSE, verificar o snapshot atual do job antes de exibir erro
      if (eventSourceRef.current !== es) return;
      closeImportStream();
      void (async () => {
        try {
          const snapshot = await api.get<ApiImportJobProgress>(`/rest-endpoints/import/jobs/${encodeURIComponent(jobId)}`);
          if (snapshot.status === 'completed' || snapshot.status === 'failed') {
            handleJobTerminal(snapshot);
            return;
          }
          setImportJob(snapshot);
          // Reabrir SSE após breve espera enquanto o job segue rodando em background
          setTimeout(() => {
            subscribeToImportJob(jobId);
          }, 900);
        } catch (err) {
          setCommitting(false);
          setCommitError(errorMessage(err));
        }
      })();
    };
  }

  async function commitImport() {
    if (!preview || committing) return;
    if (!selectedOps.length) {
      setCommitError('Selecione ao menos um endpoint para importar.');
      return;
    }
    if (!baseUrl.trim()) {
      setCommitError('Informe a URL base da API.');
      return;
    }
    if (serviceMode === 'create' && (!serviceName.trim() || !serviceSlug.trim())) {
      setCommitError('Informe nome e slug do novo serviço.');
      return;
    }
    if (serviceMode === 'existing' && !existingServiceId) {
      setCommitError('Selecione um serviço existente.');
      return;
    }

    setCommitting(true);
    setCommitError(null);
    setImportJob({
      jobId: '',
      status: 'queued',
      phaseLabel: `Enviando ${selectedOps.length} endpoint${selectedOps.length === 1 ? '' : 's'} para processamento...`,
      total: selectedOps.length,
      processed: 0,
      created: 0,
      percent: 0,
      startedAt: new Date().toISOString(),
    });

    try {
      const payload = {
        service:
          serviceMode === 'create'
            ? {
                mode: 'create' as const,
                create: {
                  name: serviceName.trim(),
                  slug: serviceSlug.trim().toLowerCase(),
                  description: serviceDescription.trim(),
                  baseUrl: baseUrl.trim(),
                  docsUrl: preview.serviceSuggestion.docsUrl,
                  sourceFormat: preview.serviceSuggestion.sourceFormat,
                },
              }
            : serviceMode === 'existing'
              ? { mode: 'existing' as const, existingId: existingServiceId }
              : { mode: 'none' as const },
        baseUrl: baseUrl.trim(),
        enabled: !draftMode,
        responsePolicy: 'metadata_only' as const,
        sharedHeaders: sharedHeaders
          .filter((h) => h.name.trim() && h.value.trim())
          .map((h) => ({ name: h.name.trim(), value: h.value, secret: h.secret })),
        operations: selectedOps.map((op) => ({
          slug: effectiveSlug(op),
          name: op.name,
          description: op.description,
          method: op.method,
          path: op.path,
          urlParams: op.urlParams,
          inputSchema: op.inputSchema,
          outputSchema: op.outputSchema,
          timeoutMs: 30000,
        })),
      };

      const started = await api.post<ApiImportJobStartResponse>('/rest-endpoints/import/jobs', payload);
      setImportJob((prev) => ({
        jobId: started.jobId,
        status: started.status,
        phaseLabel: 'Conectando ao progresso em tempo real...',
        total: started.total,
        processed: prev?.processed ?? 0,
        created: prev?.created ?? 0,
        percent: 1,
        startedAt: prev?.startedAt ?? new Date().toISOString(),
      }));
      subscribeToImportJob(started.jobId);
    } catch (err) {
      const msg = errorMessage(err);
      setCommitError(msg);
      setImportJob(null);
      setCommitting(false);
    }
  }

  const activeStep = importJob ? 3 : preview ? 2 : 1;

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
        className="mb-6 grid grid-cols-3 gap-2 border-b border-[var(--border)] pb-4"
      >
        {(
          [
            { n: 1, label: 'Fonte da API', sub: 'Catálogo, URL ou arquivo' },
            { n: 2, label: 'Revisar endpoints', sub: 'API de destino e endpoints' },
            { n: 3, label: 'Acompanhar importação', sub: 'Progresso e resultados' },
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

          {/* Serviço (App) e URL base */}
          <Panel>
            <PanelHead
              title="2. Serviço (App) e URL base"
              description="Todos os endpoints selecionados serão agrupados neste serviço e terão suas URLs montadas a partir da URL base."
            />
            <div className="grid gap-4 py-5 sm:px-5">
              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: 'create', label: 'Criar novo serviço' },
                    { id: 'existing', label: `Vincular a existente (${(servicesApi.data ?? []).length})` },
                    { id: 'none', label: 'Sem serviço (Avulsos)' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={opt.id === 'existing' && !(servicesApi.data ?? []).length}
                    onClick={() => setServiceMode(opt.id)}
                    className={cn(
                      'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-[12.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                      serviceMode === opt.id
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)]',
                    )}
                  >
                    <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                    {opt.label}
                  </button>
                ))}
              </div>

              {serviceMode === 'create' && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <FormField id="imp-svc-name" label="Nome do serviço (App)" required>
                    <Input
                      value={serviceName}
                      onChange={(e) => {
                        setServiceName(e.target.value);
                        if (!serviceSlugTouched) setServiceSlug(slugify(e.target.value));
                      }}
                      placeholder="Ex.: API Financeiro"
                    />
                  </FormField>
                  <FormField id="imp-svc-slug" label="Slug do serviço" required hint="2–40 letras minúsculas, números ou hífen.">
                    <Input
                      className="code-block"
                      value={serviceSlug}
                      onChange={(e) => {
                        setServiceSlugTouched(true);
                        setServiceSlug(e.target.value.toLowerCase());
                      }}
                    />
                  </FormField>
                  <div className="sm:col-span-2">
                    <FormField id="imp-svc-desc" label="Descrição do serviço" optional>
                      <Input value={serviceDescription} onChange={(e) => setServiceDescription(e.target.value)} />
                    </FormField>
                  </div>
                </div>
              )}

              {serviceMode === 'existing' && (
                <FormField
                  id="imp-svc-existing"
                  label="Serviço existente"
                  required
                  hint={preview.matchedService ? `Encontramos o serviço "${preview.matchedService.name}" com o mesmo slug.` : undefined}
                >
                  <SearchSelect className={SELECT_CLS} value={existingServiceId} onValueChange={(nextValue) => setExistingServiceId(nextValue)}>
                    <option value="">Selecione um serviço…</option>
                    {(servicesApi.data ?? []).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.slug})
                      </option>
                    ))}
                  </SearchSelect>
                </FormField>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  id="imp-base-url"
                  label="URL base da API"
                  required
                  hint="Prefixo usado para montar a URL final de cada endpoint (ex.: https://api.empresa.com/v1)."
                >
                  <Input
                    className="code-block"
                    placeholder="https://api.empresa.com/v1"
                    value={baseUrl}
                    onChange={(e) => setBaseUrl(e.target.value)}
                  />
                </FormField>
                {preview.servers.length > 1 && (
                  <FormField id="imp-server-pick" label="Servidores encontrados na spec" optional>
                    <SearchSelect className={SELECT_CLS} value={baseUrl} onValueChange={(nextValue) => setBaseUrl(nextValue)}>
                      {preview.servers.map((srv) => (
                        <option key={srv} value={srv}>
                          {srv}
                        </option>
                      ))}
                    </SearchSelect>
                  </FormField>
                )}
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)] p-3 text-[12.5px] text-[var(--title)]">
                <Checkbox checked={draftMode} onCheckedChange={(v) => setDraftMode(Boolean(v))} className="mt-0.5" />
                <span>
                  <strong>Salvar como rascunho (recomendado)</strong> — revise as credenciais e depois ative os endpoints individualmente ou em massa na página da API. Desmarque para ativá-los já na importação.
                </span>
              </label>
            </div>
          </Panel>

          {/* Cabeçalhos compartilhados / Autenticação */}
          <Panel>
            <PanelHead
              title="3. Autenticação e cabeçalhos compartilhados (opcional)"
              description="Credenciais nunca são copiadas da especificação. Preencha abaixo se quiser aplicar um cabeçalho padrão cifrado (AES-256-GCM) em todos os endpoints importados."
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setSharedHeaders((prev) => [...prev, { name: '', value: '', secret: true }])}
              >
                <Plus /> Cabeçalho
              </Button>
            </PanelHead>
            <div className="grid gap-3 p-5">
              {preview.authSchemes.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {preview.authSchemes.map((s) => (
                    <Badge key={s.key} variant={s.warning ? 'neutral' : 'outline'}>
                      <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
                      {s.label}
                      {s.warning ? ` — ${s.warning}` : ''}
                    </Badge>
                  ))}
                </div>
              )}

              {sharedHeaders.length ? (
                <div className="grid gap-2">
                  {sharedHeaders.map((h, i) => (
                    <div key={i} className="grid items-center gap-2 sm:grid-cols-[200px_1fr_auto_auto]">
                      <Input
                        className="code-block"
                        placeholder="Authorization"
                        value={h.name}
                        onChange={(e) =>
                          setSharedHeaders((prev) => prev.map((row, idx) => (idx === i ? { ...row, name: e.target.value } : row)))
                        }
                      />
                      <Input
                        type={h.secret ? 'password' : 'text'}
                        placeholder={h.placeholder ?? 'Valor (deixe vazio para não enviar)'}
                        value={h.value}
                        onChange={(e) =>
                          setSharedHeaders((prev) => prev.map((row, idx) => (idx === i ? { ...row, value: e.target.value } : row)))
                        }
                      />
                      <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-[var(--text)]">
                        <Checkbox
                          checked={h.secret}
                          onCheckedChange={(v) =>
                            setSharedHeaders((prev) => prev.map((row, idx) => (idx === i ? { ...row, secret: Boolean(v) } : row)))
                          }
                        />
                        Segredo
                      </label>
                      <IconButton
                        type="button"
                        aria-label="Remover cabeçalho"
                        onClick={() => setSharedHeaders((prev) => prev.filter((_, idx) => idx !== i))}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </IconButton>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[12.5px] text-[var(--muted)]">
                  Nenhum cabeçalho compartilhado configurado. Você também pode configurá-los depois em cada endpoint.
                </p>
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

          {/* Barra de progresso em tempo real (SSE) */}
          {importJob && (
            <div
              role="status"
              aria-live="polite"
              className={cn(
                'grid gap-3 rounded-[var(--radius-card)] border px-5 py-4 transition-colors',
                importJob.status === 'completed'
                  ? 'border-[var(--success)]/40 bg-[var(--success)]/5'
                  : importJob.status === 'failed'
                    ? 'border-[var(--danger)]/40 bg-[var(--danger)]/5'
                    : 'border-[var(--accent)]/40 bg-[var(--surface)]',
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {importJob.status === 'completed' ? (
                    <CheckCircle2 className="h-4 w-4 text-[var(--success)]" />
                  ) : importJob.status === 'failed' ? (
                    <AlertTriangle className="h-4 w-4 text-[var(--danger)]" />
                  ) : (
                    <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-strong)]" />
                  )}
                  <span className="text-[13.5px] font-semibold text-[var(--title)]">{importJob.phaseLabel}</span>
                </div>
                <div className="flex items-center gap-2 text-[12.5px] tabular-nums text-[var(--text)]">
                  <span>
                    <strong className="text-[var(--title)]">{importJob.created}</strong> / {importJob.total} endpoints
                  </span>
                  {(importJob.failedCount ?? 0) > 0 && (
                    <Badge variant="warning">
                      {importJob.failedCount} com erro
                    </Badge>
                  )}
                  <Badge
                    variant={
                      importJob.status === 'completed'
                        ? (importJob.failedCount ?? 0) > 0
                          ? 'warning'
                          : 'positive'
                        : importJob.status === 'failed'
                          ? 'destructive'
                          : 'outline'
                    }
                  >
                    {importJob.percent}%
                  </Badge>
                </div>
              </div>

              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--surface-muted)]">
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-300 ease-out',
                    importJob.status === 'completed'
                      ? (importJob.failedCount ?? 0) > 0
                        ? 'bg-[var(--warning)]'
                        : 'bg-[var(--success)]'
                      : importJob.status === 'failed'
                        ? 'bg-[var(--danger)]'
                        : 'bg-[var(--accent)]',
                  )}
                  style={{ width: `${Math.max(2, Math.min(100, importJob.percent))}%` }}
                />
              </div>

              {importJob.currentSlug && importJob.status !== 'completed' && importJob.status !== 'failed' && (
                <p className="flex flex-wrap items-center gap-1.5 text-[12px] text-[var(--muted)]">
                  <span>Processando:</span>
                  <code className="code-block rounded bg-[var(--surface-muted)] px-1.5 py-0.5 text-[11.5px] text-[var(--title)]">
                    {importJob.currentSlug}
                  </code>
                  {importJob.currentName && <span className="truncate">{importJob.currentName}</span>}
                </p>
              )}

              {importJob.failedItems && importJob.failedItems.length > 0 && (
                <div className="grid gap-1.5 rounded-[var(--radius-control)] border border-[var(--warning)]/35 bg-[var(--surface)] p-3">
                  <p className="text-[12px] font-semibold text-[var(--title)]">
                    Endpoints não importados ({importJob.failedCount ?? importJob.failedItems.length}):
                  </p>
                  <ul className="max-h-44 divide-y divide-[var(--border)] overflow-y-auto text-[12px]">
                    {importJob.failedItems.map((item, idx) => (
                      <li key={`${item.slug}-${idx}`} className="flex flex-wrap items-baseline gap-2 py-1.5">
                        <HttpMethodBadge method={item.method} />
                        <code className="code-block font-medium text-[var(--title)]">{item.slug}</code>
                        <span className="text-[var(--danger)]">{item.reason}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {importJob.status === 'completed' && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <p className="text-[12.5px] text-[var(--text)]">
                    <strong className="text-[var(--title)]">{importJob.created}</strong> endpoint
                    {importJob.created === 1 ? '' : 's'} criado{importJob.created === 1 ? '' : 's'}
                    {importJob.service ? (
                      <>
                        {' '}
                        no serviço <strong className="text-[var(--title)]">{importJob.service.name}</strong>
                      </>
                    ) : null}
                    {(importJob.failedCount ?? 0) > 0 ? (
                      <>
                        {' '}
                        · <strong className="text-[var(--warning)]">{importJob.failedCount}</strong> ignorado
                        {importJob.failedCount === 1 ? '' : 's'}
                      </>
                    ) : null}
                    .
                  </p>
                  <div className="flex items-center gap-2">
                    <Button type="button" variant="outline" size="sm" onClick={() => { setImportJob(null); setPreview(null); }}>
                      Importar outra API
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() =>
                        router.push(
                          importJob.service?.id ? `/endpoints?api=${importJob.service.id}` : '/endpoints',
                        )
                      }
                    >
                      {importJob.service ? `Abrir ${importJob.service.name}` : 'Ver endpoints importados'}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {commitError && <ErrorState message={commitError} />}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] px-5 py-4">
            <p className="text-[13px] text-[var(--text)]">
              <strong className="text-[var(--title)]">{selectedOps.length}</strong> endpoint{selectedOps.length === 1 ? '' : 's'} pronto
              {selectedOps.length === 1 ? '' : 's'} para importação ({draftMode ? 'como rascunho' : 'ativos imediatamente'}).
            </p>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" disabled={committing} onClick={() => { closeImportStream(); setImportJob(null); setPreview(null); }}>
                Voltar
              </Button>
              <Button
                type="button"
                size="lg"
                loading={committing}
                disabled={!selectedOps.length || conflictCount > 0 || importJob?.status === 'completed'}
                onClick={commitImport}
              >
                {committing
                  ? `Importando (${importJob?.percent ?? 0}%)...`
                  : `Importar ${selectedOps.length} endpoint${selectedOps.length === 1 ? '' : 's'}`}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
