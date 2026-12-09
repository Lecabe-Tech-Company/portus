'use client';

import { SearchSelect } from '@/components/ui/search-select';

import { useMemo, useState, type ReactNode } from 'react';
import { EyeOff, Lock, Plus, ShieldCheck, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { ErrorState } from '@/components/empty-state';
import {
  RestEndpointHooksCard,
  serializeEditableHooks,
  toEditableHooks,
  type EditableHookStep,
} from '@/components/rest-endpoint-hooks-card';
import { RestServiceAuthDialog } from '@/components/rest-service-auth-dialog';
import { RestServiceDialog } from '@/components/rest-service-dialog';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { slugify, useApi } from '@/lib/hooks';
import type {
  HttpMethod,
  RestEndpointDetail,
  RestEndpointSummary,
  RestServiceSummary,
  StoredValueMetadata,
  UrlParamMapping,
} from '@/lib/types';

const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const SELECT_CLS =
  'h-8 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] text-[var(--title)] outline-none focus-visible:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]';

interface HeaderEditRow {
  name: string;
  value: string;
  secret: boolean;
  valueSet?: boolean;
  template?: string;
}

/** Linha de query padrão oculta: nome e valor (literal ou com {{variables.NOME}}). */
interface HiddenQueryRow {
  name: string;
  value: string;
}

const EMPTY_PARAM: UrlParamMapping = {
  name: '',
  in: 'query',
  sourceKey: '',
  type: 'string',
  description: '',
  required: false,
  defaultValue: '',
};

/** Card de seção dedicado à página de criação/edição de endpoint. */
function SectionCard({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface-muted)]/45 px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="text-[14.5px] font-semibold text-[var(--title)]">{title}</h2>
          {description && <p className="mt-0.5 text-[12.5px] leading-5 text-[var(--muted)]">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

/** Infere um JSON Schema Draft-7 limpo a partir de um JSON de exemplo. */
function inferJsonSchema(sample: unknown): Record<string, unknown> {
  if (sample === null) return { type: 'null' };
  if (Array.isArray(sample)) {
    return {
      type: 'array',
      items: sample.length > 0 ? inferJsonSchema(sample[0]) : {},
    };
  }
  if (typeof sample === 'object') {
    const entries = Object.entries(sample as Record<string, unknown>);
    const properties: Record<string, unknown> = {};
    const required: string[] = [];
    for (const [k, v] of entries) {
      properties[k] = inferJsonSchema(v);
      if (v !== null && v !== undefined) required.push(k);
    }
    return {
      type: 'object',
      properties,
      ...(required.length ? { required } : {}),
    };
  }
  if (typeof sample === 'number') {
    return { type: Number.isInteger(sample) ? 'integer' : 'number' };
  }
  return { type: typeof sample };
}

function extractPlaceholders(rawUrl: string): string[] {
  const withoutQuery = rawUrl.split(/[?#]/)[0];
  const idx = withoutQuery.indexOf('://');
  const pathStart = idx >= 0 ? withoutQuery.indexOf('/', idx + 3) : -1;
  if (pathStart < 0) return [];
  const found = new Set<string>();
  for (const m of withoutQuery.slice(pathStart).matchAll(/\{([A-Za-z0-9_.\-]+)\}/g)) found.add(m[1]);
  return [...found];
}

function SchemaEditorCard({
  id,
  title,
  description,
  value,
  onChange,
  error,
  placeholder,
}: {
  id: string;
  title: string;
  description: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  placeholder: string;
}) {
  const [sampleOpen, setSampleOpen] = useState(false);
  const [sampleText, setSampleText] = useState('');

  const syntaxError = useMemo(() => {
    const trimmed = value.trim();
    if (!trimmed) return null;
    try {
      const parsed = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return 'O schema deve ser um objeto JSON ({ ... }).';
      }
      return null;
    } catch {
      return 'JSON inválido.';
    }
  }, [value]);

  function format() {
    const trimmed = value.trim();
    if (!trimmed) return;
    try {
      onChange(JSON.stringify(JSON.parse(trimmed), null, 2));
    } catch {
      toast.error('Corrija a sintaxe do JSON antes de formatar.');
    }
  }

  function generateFromSample() {
    try {
      const parsed = JSON.parse(sampleText);
      const schema = inferJsonSchema(parsed);
      onChange(JSON.stringify(schema, null, 2));
      setSampleOpen(false);
      setSampleText('');
      toast.success('JSON Schema gerado a partir do exemplo.');
    } catch {
      toast.error('O JSON de exemplo está inválido.');
    }
  }

  return (
    <SectionCard
      title={title}
      description={description}
      actions={
        <>
          <Button type="button" variant="outline" size="sm" onClick={() => setSampleOpen((v) => !v)}>
            <Sparkles /> Gerar de exemplo
          </Button>
          {value.trim() && (
            <Button type="button" variant="ghost" size="sm" onClick={format}>
              Formatar
            </Button>
          )}
        </>
      }
    >
      <div className="grid gap-3">
        {sampleOpen && (
          <div className="grid gap-2.5 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)] p-3.5">
            <p className="text-[12.5px] font-medium text-[var(--title)]">Cole um JSON de exemplo</p>
            <Textarea
              rows={5}
              className="code-block text-[12px]"
              placeholder='{"id": "ord_123", "total": 149.9, "pago": true}'
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => setSampleOpen(false)}>
                Cancelar
              </Button>
              <Button type="button" size="sm" onClick={generateFromSample} disabled={!sampleText.trim()}>
                Gerar schema
              </Button>
            </div>
          </div>
        )}
        <FormField id={id} label="JSON Schema" optional error={error ?? syntaxError ?? undefined}>
          <Textarea
            rows={8}
            className="code-block text-[12px]"
            placeholder={placeholder}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        </FormField>
      </div>
    </SectionCard>
  );
}

export function RestEndpointForm({
  initial,
  defaultServiceId,
  onSaved,
}: {
  initial?: RestEndpointDetail;
  defaultServiceId?: string | null;
  onSaved: (ep: RestEndpointDetail) => void;
}) {
  const editing = Boolean(initial);
  const servicesApi = useApi<RestServiceSummary[]>('/rest-services');
  const storedValues = useApi<StoredValueMetadata[]>('/stored-values');
  const allEndpoints = useApi<RestEndpointSummary[]>('/rest-endpoints');

  const [serviceDialogOpen, setServiceDialogOpen] = useState(false);
  const [authDialogOpen, setAuthDialogOpen] = useState(false);

  const [name, setName] = useState(initial?.name ?? '');
  const [slug, setSlug] = useState(initial?.slug ?? '');
  const [slugTouched, setSlugTouched] = useState(editing);
  const [serviceId, setServiceId] = useState<string>(initial?.serviceId ?? defaultServiceId ?? '');
  const [useServiceAuth, setUseServiceAuth] = useState<boolean>(initial?.useServiceAuth ?? true);
  const [description, setDescription] = useState(initial?.description ?? '');
  const [method, setMethod] = useState<HttpMethod>(initial?.method ?? 'GET');
  const [url, setUrl] = useState(initial?.url ?? '');
  const [timeoutMs, setTimeoutMs] = useState(String(initial?.timeoutMs ?? 30000));
  const [enabled, setEnabled] = useState(initial?.enabled ?? true);
  const [responsePolicy, setResponsePolicy] = useState<'metadata_only' | 'redacted_body'>(
    initial?.responsePolicy ?? 'metadata_only',
  );

  const [urlParams, setUrlParams] = useState<UrlParamMapping[]>(
    (initial?.urlParams ?? []).filter((p) => !p.hidden),
  );
  const [hiddenQuery, setHiddenQuery] = useState<HiddenQueryRow[]>(
    (initial?.urlParams ?? []).filter((p) => p.hidden).map((p) => ({ name: p.name, value: p.defaultValue })),
  );
  const [preHooks, setPreHooks] = useState<EditableHookStep[]>(() => toEditableHooks(initial?.hooks?.pre));
  const [postHooks, setPostHooks] = useState<EditableHookStep[]>(() => toEditableHooks(initial?.hooks?.post));
  const [headers, setHeaders] = useState<HeaderEditRow[]>(
    initial?.headers.length
      ? initial.headers.map((h) => ({
          name: h.name,
          value: h.value ?? '',
          secret: h.secret,
          valueSet: h.valueSet,
          template: h.template,
        }))
      : [],
  );
  const [inputSchemaText, setInputSchemaText] = useState(
    initial?.inputSchema ? JSON.stringify(initial.inputSchema, null, 2) : '',
  );
  const [outputSchemaText, setOutputSchemaText] = useState(
    initial?.outputSchema ? JSON.stringify(initial.outputSchema, null, 2) : '',
  );

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const detectedPlaceholders = useMemo(() => extractPlaceholders(url), [url]);
  const unmappedPlaceholders = useMemo(
    () => detectedPlaceholders.filter((p) => !urlParams.some((u) => u.in === 'path' && u.name === p)),
    [detectedPlaceholders, urlParams],
  );

  const urlPreview = useMemo(() => {
    const base = url.trim();
    if (!base) return '';
    const queryMappings = urlParams.filter((p) => p.in === 'query' && p.name.trim());
    if (!queryMappings.length && !hiddenQuery.some((h) => h.name.trim())) return base;
    const sep = base.includes('?') ? '&' : '?';
    const qs = queryMappings
      .map((p) => `${p.name}={${p.variableName ? 'protegido' : p.sourceKey.trim() || p.name}}`)
      .concat(hiddenQuery.filter((h) => h.name.trim()).map((h) => `${h.name.trim()}={oculto}`))
      .join('&');
    return `${base}${sep}${qs}`;
  }, [url, urlParams, hiddenQuery]);

  function onNameChange(v: string) {
    setName(v);
    if (!slugTouched) setSlug(slugify(v));
  }

  function addDetectedPlaceholders() {
    if (!unmappedPlaceholders.length) return;
    setUrlParams((prev) => [
      ...prev,
      ...unmappedPlaceholders.map((p) => ({
        ...EMPTY_PARAM,
        name: p,
        in: 'path' as const,
        required: true,
      })),
    ]);
  }

  function parseOptionalSchema(raw: string, field: 'inputSchema' | 'outputSchema'): Record<string, unknown> | null {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(
        field === 'inputSchema' ? 'Schema de input deve ser um objeto JSON.' : 'Schema de output deve ser um objeto JSON.',
      );
    }
    return parsed as Record<string, unknown>;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErrors({});
    setError(null);

    let inputSchema: Record<string, unknown> | null = null;
    let outputSchema: Record<string, unknown> | null = null;
    try {
      inputSchema = parseOptionalSchema(inputSchemaText, 'inputSchema');
    } catch {
      setErrors({ inputSchema: 'JSON Schema de input inválido.' });
      return;
    }
    try {
      outputSchema = parseOptionalSchema(outputSchemaText, 'outputSchema');
    } catch {
      setErrors({ outputSchema: 'JSON Schema de output inválido.' });
      return;
    }

    let serializedPre;
    let serializedPost;
    try {
      serializedPre = serializeEditableHooks(preHooks);
      serializedPost = serializeEditableHooks(postHooks);
    } catch (err) {
      setError((err as Error).message);
      return;
    }

    setSaving(true);
    const payload = {
      name,
      slug,
      description,
      serviceId: serviceId || null,
      useServiceAuth,
      method,
      url,
      timeoutMs: Math.min(Math.max(Number(timeoutMs) || 30000, 1000), 60000),
      enabled,
      responsePolicy,
      urlParams: urlParams
        .filter((p) => p.name.trim())
        .map((p) => ({
          ...p,
          name: p.name.trim(),
          sourceKey: p.sourceKey.trim(),
          description: p.description.trim(),
        }))
        .concat(
          hiddenQuery
            .filter((h) => h.name.trim())
            .map((h) => ({ ...EMPTY_PARAM, in: 'query' as const, name: h.name.trim(), defaultValue: h.value, hidden: true })),
        ),
      headers: headers
        .filter((h) => h.name.trim())
        .map((h) => ({
          name: h.name.trim(),
          value: h.template ? '' : h.value,
          secret: h.template ? true : h.secret,
          template: h.template || null,
        })),
      inputSchema,
      outputSchema,
      hooks: {
        pre: serializedPre,
        post: serializedPost,
      },
    };

    try {
      const saved = editing
        ? await api.patch<RestEndpointDetail>(`/rest-endpoints/${initial!.id}`, payload)
        : await api.post<RestEndpointDetail>('/rest-endpoints', payload);
      toast.success(editing ? 'Endpoint atualizado.' : 'Endpoint criado.');
      onSaved(saved);
    } catch (err) {
      setErrors(fieldErrors(err));
      setError(errorMessage(err));
    }
    setSaving(false);
  }

  const selectedService = useMemo(
    () => (servicesApi.data ?? []).find((s) => s.id === serviceId) ?? null,
    [servicesApi.data, serviceId],
  );
  const isOwnServiceAuthEndpoint = Boolean(
    initial?.id &&
      selectedService?.auth?.type === 'custom_token' &&
      (selectedService.auth.config as Record<string, unknown> | null)?.authEndpointId === initial.id,
  );

  return (
    <>
      <form onSubmit={submit} className="grid gap-5" noValidate>
        {/* Card 1: Identificação e Requisição HTTP */}
        <SectionCard
          title="Endpoint e requisição"
          description="Identificação, API de destino, método HTTP, URL e comportamento de execução."
        >
          <div className="grid gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="ep-name" label="Nome" required error={errors.name}>
                <Input placeholder="Consultar pedido" value={name} onChange={(e) => onNameChange(e.target.value)} />
              </FormField>
              <FormField
                id="ep-slug"
                label="Slug"
                required
                hint="2–40 letras minúsculas, números ou hífen."
                error={errors.slug}
              >
                <Input
                  className="code-block"
                  placeholder="consultar-pedido"
                  value={slug}
                  onChange={(e) => {
                    setSlugTouched(true);
                    setSlug(e.target.value.toLowerCase());
                  }}
                />
              </FormField>
            </div>

            <FormField
              id="ep-service"
              label="API"
              optional
              hint="Agrupa este endpoint com os demais da mesma API e permite herdar autenticação OAuth/Token."
              error={errors.serviceId}
            >
              <div className="flex flex-wrap items-center gap-2">
                <SearchSelect
                  id="ep-service"
                  className={`${SELECT_CLS} h-9 flex-1`}
                  value={serviceId}
                  onValueChange={(nextValue) => setServiceId(nextValue)}
                >
                  <option value="">Sem API vinculada (Avulso)</option>
                  {(servicesApi.data ?? []).map((svc) => (
                    <option key={svc.id} value={svc.id}>
                      {svc.name} ({svc.slug})
                    </option>
                  ))}
                </SearchSelect>
                <Button type="button" variant="outline" size="sm" onClick={() => setServiceDialogOpen(true)}>
                  <Plus /> Nova API
                </Button>
              </div>
            </FormField>

            <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
              <FormField id="ep-method" label="Método HTTP" required error={errors.method}>
                <SearchSelect className={SELECT_CLS} value={method} onValueChange={(nextValue) => setMethod(nextValue as HttpMethod)}>
                  {METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </SearchSelect>
              </FormField>
              <FormField
                id="ep-url"
                label="URL de destino"
                required
                hint="Use {nome} para parâmetros de path (ex.: https://api.exemplo.com/v1/pedidos/{id}). IPs internos são bloqueados."
                error={errors.url}
              >
                <Input
                  className="code-block"
                  placeholder="https://api.exemplo.com/v1/pedidos/{id}"
                  value={url}
                  onChange={(e) => {
                    setUrl(e.target.value);
                    setResponsePolicy('metadata_only');
                  }}
                />
              </FormField>
            </div>

            {urlPreview && (
              <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)] px-3 py-2 text-[12px]">
                <Badge variant="outline" className="font-mono">
                  {method}
                </Badge>
                <span className="code-block min-w-0 flex-1 break-all text-[var(--title)]">{urlPreview}</span>
              </div>
            )}

            <FormField
              id="ep-desc"
              label="Descrição"
              optional
              hint="Ajuda o agente a entender quando e como chamar este endpoint."
              error={errors.description}
            >
              <Textarea
                rows={2}
                placeholder="Busca detalhes de um pedido por ID e permite filtrar itens por status."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </FormField>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                id="ep-timeout"
                label="Timeout (ms)"
                hint="Tempo total de 1.000 a 60.000 ms, incluindo pré-chamadas, DNS e resposta."
                error={errors.timeoutMs}
              >
                <Input
                  type="number"
                  min={1000}
                  max={60000}
                  step={1000}
                  value={timeoutMs}
                  onChange={(e) => setTimeoutMs(e.target.value)}
                />
              </FormField>
              <FormField
                id="ep-response-policy"
                label="Resposta com credenciais"
                hint="Libere o corpo apenas para APIs confiáveis."
              >
                {(controlProps) => (
                  <div className="grid gap-1.5">
                    <label className="flex cursor-pointer items-center gap-2 text-[13px]">
                      <Checkbox
                        {...controlProps}
                        checked={responsePolicy === 'redacted_body'}
                        onCheckedChange={(v) => setResponsePolicy(v === true ? 'redacted_body' : 'metadata_only')}
                      />
                      Permitir corpo de sucesso sanitizado
                    </label>
                    <p className="text-[12px] text-[var(--muted)]">
                      Desmarcado: somente status e metadados em chamadas com credenciais.
                    </p>
                    <p className="text-[12px] text-[var(--muted)]">
                      Para filtrar campos, use <code className="code-block">&quot;additionalProperties&quot;: false</code> no schema de saída: só as <code className="code-block">properties</code> declaradas chegam ao agente.
                    </p>
                  </div>
                )}
              </FormField>
              <div className="flex items-end pb-1">
                <label className="flex cursor-pointer items-center gap-2.5 text-[13px] font-medium text-[var(--title)]">
                  <Checkbox checked={enabled} onCheckedChange={(v) => setEnabled(Boolean(v))} />
                  Endpoint ativo (disponível para agentes)
                </label>
              </div>
            </div>
          </div>
        </SectionCard>

        {/* Card 2: Fluxo de Execução — Pré-chamadas e Pós-chamadas (em destaque!) */}
        <RestEndpointHooksCard
          currentEndpointId={initial?.id}
          selectedService={selectedService}
          isOwnServiceAuthEndpoint={isOwnServiceAuthEndpoint}
          useServiceAuth={useServiceAuth}
          onUseServiceAuthChange={setUseServiceAuth}
          onOpenServiceAuth={() => setAuthDialogOpen(true)}
          allEndpoints={allEndpoints.data ?? []}
          preHooks={preHooks}
          postHooks={postHooks}
          onPreHooksChange={setPreHooks}
          onPostHooksChange={setPostHooks}
        />

        {/* Card 3: Parâmetros de URL */}
        <SectionCard
          title="Parâmetros de URL (Path e Query)"
          description="Configure parâmetros dinâmicos da URL, parâmetros múltiplos (array) e variáveis protegidas."
          actions={
            <>
              {unmappedPlaceholders.length > 0 && (
                <Button type="button" variant="outline" size="sm" onClick={addDetectedPlaceholders}>
                  <Wand2 /> Mapear {unmappedPlaceholders.map((p) => `{${p}}`).join(', ')}
                </Button>
              )}
              <Button type="button" variant="outline" size="sm" onClick={() => setUrlParams((p) => [...p, { ...EMPTY_PARAM }])}>
                <Plus /> Adicionar parâmetro
              </Button>
            </>
          }
        >
          <div className="grid gap-3">
            {errors.urlParams && <p className="text-[12.5px] text-[var(--danger)]">{errors.urlParams}</p>}
            {urlParams.length === 0 ? (
              <p className="text-[13px] text-[var(--muted)]">
                Nenhum parâmetro mapeado ainda. Adicione parâmetros de <code className="code-block">query</code> (ex.:{' '}
                <code className="code-block">?status=open&amp;page=1</code>) ou{' '}
                <code className="code-block">path</code> (ex.: <code className="code-block">{'{id}'}</code>).
              </p>
            ) : (
              <div className="grid gap-3">
                {urlParams.map((p, idx) => (
                  <div
                    key={idx}
                    className="grid gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)]/65 p-3.5"
                  >
                    <div className="grid gap-2.5 sm:grid-cols-[120px_1fr_1fr_120px_auto]">
                      <FormField id={`p-in-${idx}`} label="Destino">
                        <SearchSelect
                          className={SELECT_CLS}
                          value={p.in}
                          onValueChange={(nextValue) =>
                            setUrlParams((rows) =>
                              rows.map((r, j) =>
                                j === idx
                                  ? { ...r, in: nextValue as 'path' | 'query', required: nextValue === 'path' ? true : r.required }
                                  : r,
                              ),
                            )
                          }
                        >
                          <option value="query">Query (?k=v)</option>
                          <option value="path">Path ({'{k}'})</option>
                        </SearchSelect>
                      </FormField>
                      <FormField id={`p-name-${idx}`} label="Nome na URL" required>
                        <Input
                          className="code-block"
                          placeholder={p.in === 'path' ? 'id' : 'page'}
                          value={p.name}
                          onChange={(e) =>
                            setUrlParams((rows) => rows.map((r, j) => (j === idx ? { ...r, name: e.target.value } : r)))
                          }
                        />
                      </FormField>
                      <FormField id={`p-src-${idx}`} label="Nome para o agente" optional>
                        <Input
                          className="code-block"
                          placeholder={p.name || 'mesmo nome'}
                          value={p.sourceKey}
                          onChange={(e) =>
                            setUrlParams((rows) =>
                              rows.map((r, j) => (j === idx ? { ...r, sourceKey: e.target.value } : r)),
                            )
                          }
                        />
                      </FormField>
                      <FormField id={`p-type-${idx}`} label="Tipo">
                        <SearchSelect
                          className={SELECT_CLS}
                          value={p.type}
                          onValueChange={(nextValue) =>
                            setUrlParams((rows) =>
                              rows.map((r, j) =>
                                j === idx ? { ...r, type: nextValue as UrlParamMapping['type'] } : r,
                              ),
                            )
                          }
                        >
                          <option value="string">string</option>
                          <option value="integer">integer</option>
                          <option value="number">number</option>
                          <option value="boolean">boolean</option>
                        </SearchSelect>
                      </FormField>
                      <div className="flex items-end">
                        <IconButton
                          aria-label="Remover parâmetro"
                          onClick={() => setUrlParams((rows) => rows.filter((_, j) => j !== idx))}
                        >
                          <Trash2 />
                        </IconButton>
                      </div>
                    </div>

                    <FormField
                      id={`p-variable-${idx}`}
                      label="Variable protegida"
                      hint="Se selecionada, o agente não poderá informar nem sobrescrever este parâmetro."
                    >
                      <SearchSelect
                        className={SELECT_CLS}
                        value={p.variableName ?? ''}
                        onValueChange={(nextValue) =>
                          setUrlParams((rows) =>
                            rows.map((r, j) =>
                              j === idx
                                ? {
                                    ...r,
                                    variableName: nextValue || undefined,
                                    defaultValue: nextValue ? '' : r.defaultValue,
                                    required: nextValue ? false : r.required,
                                  }
                                : r,
                            ),
                          )
                        }
                      >
                        <option value="">Valor informado pelo agente / padrão literal</option>
                        {(storedValues.data ?? [])
                          .filter((v) => v.kind === 'variable')
                          .map((v) => (
                            <option key={v.id} value={v.name}>
                              {v.name}
                            </option>
                          ))}
                      </SearchSelect>
                    </FormField>

                    <div className="grid gap-2.5 sm:grid-cols-[1fr_180px_auto]">
                      <FormField id={`p-desc-${idx}`} label="Descrição para o agente" optional>
                        <Input
                          placeholder="Ex.: Quantidade de itens por página"
                          value={p.description}
                          onChange={(e) =>
                            setUrlParams((rows) =>
                              rows.map((r, j) => (j === idx ? { ...r, description: e.target.value } : r)),
                            )
                          }
                        />
                      </FormField>
                      <FormField id={`p-def-${idx}`} label="Valor padrão" optional>
                        <Input
                          className="code-block"
                          placeholder="Opcional"
                          value={p.defaultValue}
                          disabled={Boolean(p.variableName)}
                          onChange={(e) =>
                            setUrlParams((rows) =>
                              rows.map((r, j) => (j === idx ? { ...r, defaultValue: e.target.value } : r)),
                            )
                          }
                        />
                      </FormField>
                      <div className="flex flex-wrap items-end gap-4 pb-1.5">
                        <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-[var(--title)]">
                          <Checkbox
                            checked={p.required}
                            disabled={Boolean(p.variableName)}
                            onCheckedChange={(v) =>
                              setUrlParams((rows) =>
                                rows.map((r, j) => (j === idx ? { ...r, required: Boolean(v) } : r)),
                              )
                            }
                          />
                          Obrigatório
                        </label>
                        {p.in === 'query' && (
                          <label
                            className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-[var(--title)]"
                            title="Aceita array de valores e repete a chave na query string (ex.: ?id[]=1&id[]=2)"
                          >
                            <Checkbox
                              checked={Boolean(p.multiple)}
                              disabled={Boolean(p.variableName)}
                              onCheckedChange={(v) =>
                                setUrlParams((rows) =>
                                  rows.map((r, j) => (j === idx ? { ...r, multiple: Boolean(v) } : r)),
                                )
                              }
                            />
                            Múltiplos (array)
                          </label>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </SectionCard>

        {/* Card 3b: Query padrão oculta */}
        <SectionCard
          title="Query padrão (oculta do agente)"
          description="Parâmetros de query sempre enviados com o seu valor. O agente não vê nem consegue alterar. Use {{variables.NOME}} ou {{secrets.NOME}} para valores de Secrets & Variables do Plugway."
          actions={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setHiddenQuery((rows) => [...rows, { name: '', value: '' }])}
            >
              <Plus /> Adicionar query padrão
            </Button>
          }
        >
          <div className="grid gap-2.5">
            {hiddenQuery.length === 0 ? (
              <p className="text-[13px] text-[var(--muted)]">
                Nenhuma query padrão. Ex.: <code className="code-block">format=json</code> ou{' '}
                <code className="code-block">{'empresa={{variables.EMPRESA_ID}}'}</code>.
              </p>
            ) : (
              hiddenQuery.map((h, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <Input
                    aria-label="Nome da query padrão"
                    placeholder="format"
                    className="code-block w-full sm:w-52"
                    value={h.name}
                    onChange={(e) =>
                      setHiddenQuery((rows) => rows.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))
                    }
                  />
                  <Input
                    aria-label="Valor da query padrão"
                    placeholder="json, {{variables.NOME}} ou {{secrets.NOME}}"
                    className="code-block min-w-48 flex-1"
                    value={h.value}
                    onChange={(e) =>
                      setHiddenQuery((rows) => rows.map((r, j) => (j === i ? { ...r, value: e.target.value } : r)))
                    }
                  />
                  <SearchSelect
                    aria-label="Inserir Secret ou Variable"
                    className="h-8 max-w-56 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2 text-[12px] text-[var(--title)]"
                    value=""
                    onValueChange={(nextValue) => {
                      const v = storedValues.data?.find((sv) => sv.id === nextValue);
                      if (!v) return;
                      const token = `{{${v.kind === 'secret' ? 'secrets' : 'variables'}.${v.name}}}`;
                      setHiddenQuery((rows) => rows.map((r, j) => (j === i ? { ...r, value: r.value + token } : r)));
                    }}
                  >
                    <option value="">Inserir referência…</option>
                    {(storedValues.data ?? []).map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.kind === 'secret' ? 'Secret' : 'Variable'} · {v.name}
                      </option>
                    ))}
                  </SearchSelect>
                  <IconButton
                    aria-label="Remover query padrão"
                    onClick={() => setHiddenQuery((rows) => rows.filter((_, j) => j !== i))}
                  >
                    <Trash2 />
                  </IconButton>
                </div>
              ))
            )}
            <p className="flex items-center gap-1.5 text-[12px] text-[var(--muted)]">
              <EyeOff className="size-3" aria-hidden="true" />
              Se o agente enviar uma query com o mesmo nome, ela é descartada e o seu valor é usado. Secrets exigem URL
              HTTPS com a origem autorizada no Secret.
            </p>
          </div>
        </SectionCard>

        {/* Card 4: Cabeçalhos (Headers) */}
        <SectionCard
          title="Cabeçalhos padrões (Headers)"
          description="Use valor literal ou referência protegida, como Bearer {{ secrets.TOKEN }} ou {{ variables.NOME }}."
          actions={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setHeaders((h) => [...h, { name: '', value: '', secret: true }])}
            >
              <Plus /> Adicionar header
            </Button>
          }
        >
          <div className="grid gap-2.5">
            {storedValues.error && (
              <p className="text-[12px] text-[var(--danger)]">
                Não foi possível carregar Secrets &amp; Variables. Referências existentes permanecem preservadas.
              </p>
            )}
            {headers.length === 0 ? (
              <p className="text-[13px] text-[var(--muted)]">
                Nenhum cabeçalho padrão configurado. Você pode adicionar credenciais aqui, herdar a autenticação da API ou
                injetar via pré-chamada.
              </p>
            ) : (
              headers.map((h, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <Input
                    aria-label="Nome do cabeçalho"
                    placeholder="Authorization"
                    className="code-block w-full sm:w-52"
                    value={h.name}
                    onChange={(e) =>
                      setHeaders((rows) => rows.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))
                    }
                  />
                  <Input
                    aria-label="Valor do cabeçalho"
                    type={h.secret ? 'password' : 'text'}
                    disabled={Boolean(h.template)}
                    autoComplete="off"
                    placeholder={
                      h.secret && h.valueSet ? '•••••••• (salvo — deixe vazio para manter)' : 'Bearer {{ secrets.TOKEN }}'
                    }
                    className="code-block min-w-48 flex-1"
                    value={h.value}
                    onChange={(e) =>
                      setHeaders((rows) => rows.map((r, j) => (j === i ? { ...r, value: e.target.value } : r)))
                    }
                  />
                  <label
                    className="flex cursor-pointer items-center gap-1.5 px-1 text-[12.5px] text-[var(--text)]"
                    title="Quando marcado, o valor é mascarado e o agente não pode sobrescrevê-lo"
                  >
                    <Checkbox
                      checked={h.secret}
                      disabled={Boolean(h.template)}
                      onCheckedChange={(v) =>
                        setHeaders((rows) => rows.map((r, j) => (j === i ? { ...r, secret: Boolean(v) } : r)))
                      }
                    />
                    <Lock className="h-3 w-3 text-[var(--muted)]" aria-hidden="true" />
                    Segredo
                  </label>
                  <SearchSelect
                    aria-label="Inserir Secret ou Variable"
                    className="h-8 max-w-56 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2 text-[12px] text-[var(--title)]"
                    value=""
                    onValueChange={(nextValue) => {
                      const v = storedValues.data?.find((sv) => sv.id === nextValue);
                      if (v) {
                        setHeaders((rows) =>
                          rows.map((r, j) =>
                            j === i
                              ? {
                                  ...r,
                                  value: '',
                                  secret: true,
                                  template:
                                    (r.template ?? (r.name.toLowerCase() === 'authorization' ? 'Bearer ' : '')) +
                                    '{{' +
                                    (v.kind === 'secret' ? 'secrets' : 'variables') +
                                    '.' +
                                    v.name +
                                    '}}',
                                }
                              : r,
                          ),
                        );
                      }
                    }}
                  >
                    <option value="">Inserir referência…</option>
                    {(storedValues.data ?? []).map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.kind === 'secret' ? 'Secret' : 'Variable'} · {v.name}
                      </option>
                    ))}
                  </SearchSelect>
                  {h.template && (
                    <div className="flex w-full items-center gap-2 pl-1">
                      <Input
                        aria-label="Template do header"
                        className="code-block flex-1"
                        value={h.template}
                        onChange={(e) =>
                          setHeaders((rows) =>
                            rows.map((r, j) => (j === i ? { ...r, template: e.target.value, value: '', secret: true } : r)),
                          )
                        }
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setHeaders((rows) =>
                            rows.map((r, j) =>
                              j === i ? { ...r, template: undefined, value: '', valueSet: false } : r,
                            ),
                          )
                        }
                      >
                        Usar literal
                      </Button>
                    </div>
                  )}
                  <IconButton
                    aria-label="Remover header"
                    onClick={() => setHeaders((rows) => rows.filter((_, j) => j !== i))}
                  >
                    <Trash2 />
                  </IconButton>
                </div>
              ))
            )}
          </div>
        </SectionCard>

        {/* Cards 5 e 6: Schemas de Input e Output */}
        <div className="grid gap-5 lg:grid-cols-2">
          <SchemaEditorCard
            id="ep-input-schema"
            title="Schema de Input (Corpo da Requisição)"
            description={
              method === 'GET'
                ? 'Chamadas GET não enviam corpo HTTP (use Parâmetros de URL). Deixe vazio para GET.'
                : 'O corpo enviado na chamada é validado contra este JSON Schema antes da requisição.'
            }
            value={inputSchemaText}
            onChange={setInputSchemaText}
            error={errors.inputSchema}
            placeholder={`{\n  "type": "object",\n  "required": ["clienteId", "valor"],\n  "properties": {\n    "clienteId": { "type": "string" },\n    "valor": { "type": "number", "minimum": 0 }\n  }\n}`}
          />
          <SchemaEditorCard
            id="ep-output-schema"
            title="Schema de Output (Corpo da Resposta)"
            description="Documenta o formato esperado da resposta da API para os agentes."
            value={outputSchemaText}
            onChange={setOutputSchemaText}
            error={errors.outputSchema}
            placeholder={`{\n  "type": "object",\n  "properties": {\n    "id": { "type": "string" },\n    "status": { "type": "string" }\n  }\n}`}
          />
        </div>

        {error && <ErrorState message={error} />}

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] px-5 py-3.5">
          <p className="flex items-center gap-1.5 text-[12.5px] text-[var(--muted)]">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--positive)]" aria-hidden="true" /> Cabeçalhos e valores
            extraídos marcados como segredo ficam protegidos e URLs internas são bloqueadas.
          </p>
          <Button type="submit" size="lg" loading={saving}>
            {editing ? 'Salvar alterações' : 'Criar endpoint'}
          </Button>
        </div>
      </form>

      <RestServiceDialog
        open={serviceDialogOpen}
        onOpenChange={setServiceDialogOpen}
        onSaved={(svc) => {
          setServiceId(svc.id);
          void servicesApi.reload();
        }}
      />

      {selectedService && (
        <RestServiceAuthDialog
          open={authDialogOpen}
          service={selectedService}
          endpoints={(allEndpoints.data ?? []).filter((e) => e.serviceId === selectedService.id)}
          onOpenChange={setAuthDialogOpen}
          onSaved={() => {
            void servicesApi.reload();
          }}
        />
      )}
    </>
  );
}
