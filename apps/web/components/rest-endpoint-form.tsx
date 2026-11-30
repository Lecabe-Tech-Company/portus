'use client';

import { useMemo, useState } from 'react';
import { Lock, Plus, ShieldCheck, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { ErrorState } from '@/components/empty-state';
import { Panel, PanelHead } from '@/components/panel';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { slugify, useApi } from '@/lib/hooks';
import { RestServiceDialog } from '@/components/rest-service-dialog';
import type {
  EndpointHookStep,
  HttpMethod,
  RestEndpointDetail,
  RestEndpointSummary,
  RestServiceSummary,
  StoredValueMetadata,
  UrlParamMapping,
} from '@/lib/types';

const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const SELECT_CLS =
  'h-8 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2 text-[13px] text-[var(--title)] outline-none focus-visible:border-[var(--accent)] focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]';

interface HeaderEditRow {
  name: string;
  value: string;
  secret: boolean;
  valueSet?: boolean;
  template?: string;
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

function SchemaEditor({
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
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return 'O schema deve ser um objeto JSON ({ ... }).';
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
    const trimmed = sampleText.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed);
      onChange(JSON.stringify(inferJsonSchema(parsed), null, 2));
      setSampleOpen(false);
      setSampleText('');
      toast.success('JSON Schema gerado a partir do exemplo.');
    } catch {
      toast.error('Cole um JSON de exemplo válido.');
    }
  }

  return (
    <Panel>
      <PanelHead title={title} description={description}>
        <Button type="button" variant="ghost" size="sm" onClick={() => setSampleOpen((v) => !v)}>
          <Sparkles /> Gerar de exemplo
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={format} disabled={!value.trim() || Boolean(syntaxError)}>
          Formatar
        </Button>
      </PanelHead>
      <div className="grid gap-3 p-5">
        {sampleOpen && (
          <div className="grid gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)] p-3">
            <p className="text-[12px] font-medium text-[var(--title)]">Cole um JSON de exemplo para gerar o schema automaticamente</p>
            <Textarea
              rows={4}
              className="code-block text-[12px]"
              placeholder='{"clienteId": "123", "itens": [{"sku": "ABC", "qtd": 2}]}'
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
            spellCheck={false}
            className="code-block text-[12px]"
            placeholder={placeholder}
            value={value}
            onChange={(e) => onChange(e.target.value)}
          />
        </FormField>
      </div>
    </Panel>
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
  const [serviceDialogOpen, setServiceDialogOpen] = useState(false);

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
  const [responsePolicy, setResponsePolicy] = useState<'metadata_only' | 'redacted_body'>(initial?.responsePolicy ?? 'metadata_only');

  const [urlParams, setUrlParams] = useState<UrlParamMapping[]>(initial?.urlParams ?? []);
  const storedValues = useApi<StoredValueMetadata[]>('/stored-values');
  const allEndpoints = useApi<RestEndpointSummary[]>('/rest-endpoints');
  const [preHooks, setPreHooks] = useState<EndpointHookStep[]>(initial?.hooks?.pre ?? []);
  const [postHooks, setPostHooks] = useState<EndpointHookStep[]>(initial?.hooks?.post ?? []);
  const [headers, setHeaders] = useState<HeaderEditRow[]>(
    initial?.headers.length
      ? initial.headers.map((h) => ({ name: h.name, value: h.value ?? '', secret: h.secret, valueSet: h.valueSet, template: h.template }))
      : [],
  );
  const [inputSchemaText, setInputSchemaText] = useState(initial?.inputSchema ? JSON.stringify(initial.inputSchema, null, 2) : '');
  const [outputSchemaText, setOutputSchemaText] = useState(initial?.outputSchema ? JSON.stringify(initial.outputSchema, null, 2) : '');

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
    if (!queryMappings.length) return base;
    const sep = base.includes('?') ? '&' : '?';
    const qs = queryMappings.map((p) => `${p.name}={${p.variableName ? 'protegido' : p.sourceKey.trim() || p.name}}`).join('&');
    return `${base}${sep}${qs}`;
  }, [url, urlParams]);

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
      throw new Error(field === 'inputSchema' ? 'Schema de input deve ser um objeto JSON.' : 'Schema de output deve ser um objeto JSON.');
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
        })),
      headers: headers
        .filter((h) => h.name.trim())
        .map((h) => ({ name: h.name.trim(), value: h.template ? '' : h.value, secret: h.template ? true : h.secret, template:h.template || null })),
      inputSchema,
      outputSchema,
      hooks: {
        pre: preHooks
          .filter((h) => h.endpointId)
          .map((h) => ({ id: h.id, endpointId: h.endpointId, label: h.label?.trim() ?? '', onError: h.onError })),
        post: postHooks
          .filter((h) => h.endpointId)
          .map((h) => ({ id: h.id, endpointId: h.endpointId, label: h.label?.trim() ?? '', onError: h.onError })),
      },
    };

    try {
      const saved = editing
        ? await api.patch<RestEndpointDetail>(`/rest-endpoints/${initial!.id}`, payload)
        : await api.post<RestEndpointDetail>('/rest-endpoints', payload);
      toast.success(editing ? 'Endpoint REST atualizado.' : 'Endpoint REST criado.');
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
      <Panel>
        <PanelHead
          title="Endpoint e requisição"
          description="O agente chama este endpoint pelo slug através do MCP Plugway REST (por trás de list_mcp_tools e call_mcp_tool)."
        />
        <div className="grid gap-4 p-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="ep-name" label="Nome" required error={errors.name}>
              <Input placeholder="Consultar pedido" value={name} onChange={(e) => onNameChange(e.target.value)} />
            </FormField>
            <FormField id="ep-slug" label="Slug" required hint="2–40 letras minúsculas, números ou hífen." error={errors.slug}>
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
            label="Serviço (App)"
            optional
            hint="Agrupa este endpoint com outros do mesmo sistema na lista e na liberação por credencial."
            error={errors.serviceId}
          >
            <div className="flex flex-wrap items-center gap-2">
              <select
                id="ep-service"
                className={`${SELECT_CLS} h-9 flex-1`}
                value={serviceId}
                onChange={(e) => setServiceId(e.target.value)}
              >
                <option value="">Sem serviço (Avulso)</option>
                {(servicesApi.data ?? []).map((svc) => (
                  <option key={svc.id} value={svc.id}>
                    {svc.name} ({svc.slug})
                  </option>
                ))}
              </select>
              <Button type="button" variant="outline" size="sm" onClick={() => setServiceDialogOpen(true)}>
                <Plus /> Novo serviço
              </Button>
            </div>
          </FormField>

          {serviceId && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)] px-3 py-2 text-[12.5px]">
              {isOwnServiceAuthEndpoint ? (
                <span className="text-[var(--muted)]">
                  Este endpoint está configurado como o <strong className="text-[var(--title)]">gerador de token</strong> do serviço (não herda o token para evitar loop).
                </span>
              ) : (
                <>
                  <label className="flex cursor-pointer items-center gap-2 text-[var(--title)]">
                    <Checkbox checked={useServiceAuth} onCheckedChange={(v) => setUseServiceAuth(Boolean(v))} />
                    <span>Herdar autenticação gerenciada do serviço</span>
                  </label>
                  {selectedService?.auth && selectedService.auth.type !== 'none' ? (
                    <Badge variant={selectedService.auth.status === 'active' ? 'positive' : 'outline'}>
                      {selectedService.auth.headerName}: {selectedService.auth.type === 'custom_token' ? 'Token gerenciado' : 'OAuth 2.0'}
                    </Badge>
                  ) : (
                    <span className="text-[11.5px] text-[var(--muted)]">Nenhuma auth configurada neste serviço</span>
                  )}
                </>
              )}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
            <FormField id="ep-method" label="Método HTTP" required error={errors.method}>
              <select className={SELECT_CLS} value={method} onChange={(e) => setMethod(e.target.value as HttpMethod)}>
                {METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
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
                onChange={(e) => { setUrl(e.target.value); setResponsePolicy('metadata_only'); }}
              />
            </FormField>
          </div>

          {urlPreview && (
            <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)] px-3 py-2 text-[12px]">
              <Badge variant="outline" className="font-mono">{method}</Badge>
              <span className="code-block min-w-0 flex-1 break-all text-[var(--title)]">{urlPreview}</span>
            </div>
          )}

          <FormField
            id="ep-desc"
            label="Descrição"
            optional
            hint="Ajuda o agente a entender quando e como usar este endpoint na descoberta via list_mcp_tools."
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
            <FormField id="ep-timeout" label="Timeout (ms)" hint="Tempo total de 1.000 a 60.000 ms, incluindo DNS, redirects e resposta." error={errors.timeoutMs}>
              <Input type="number" min={1000} max={60000} step={1000} value={timeoutMs} onChange={(e) => setTimeoutMs(e.target.value)} />
            </FormField>
            <FormField id="ep-response-policy" label="Resposta com credenciais" hint="Libere o corpo apenas para APIs confiáveis. A detecção de segredos não é infalível.">
              {(controlProps) => (
                <div className="grid gap-2">
                  <label className="flex items-center gap-2 text-[13px]">
                    <Checkbox {...controlProps} checked={responsePolicy === 'redacted_body'} onCheckedChange={(v) => setResponsePolicy(v === true ? 'redacted_body' : 'metadata_only')} />
                    Permitir corpo de sucesso sanitizado
                  </label>
                  <p className="text-[12px] text-[var(--muted)]">Desmarcado: somente status e metadados em chamadas com credenciais.</p>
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
      </Panel>

      <Panel>
        <PanelHead
          title="Mapeamento de parâmetros de URL (Path e Query)"
          description="Configure parâmetros dinâmicos da URL para chamadas GET e demais métodos. Opcionalmente renomeie a chave recebida na camada MCP."
        >
          {unmappedPlaceholders.length > 0 && (
            <Button type="button" variant="outline" size="sm" onClick={addDetectedPlaceholders}>
              <Wand2 /> Mapear {unmappedPlaceholders.map((p) => `{${p}}`).join(', ')}
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => setUrlParams((p) => [...p, { ...EMPTY_PARAM }])}>
            <Plus /> Adicionar parâmetro
          </Button>
        </PanelHead>
        <div className="grid gap-3 p-5">
          {errors.urlParams && <p className="text-[12.5px] text-[var(--danger)]">{errors.urlParams}</p>}
          {urlParams.length === 0 ? (
            <p className="text-[13px] text-[var(--muted)]">
              Nenhum parâmetro mapeado ainda. Adicione parâmetros de <code className="code-block">query</code> (ex.: <code className="code-block">?status=open&amp;page=1</code>) ou{' '}
              <code className="code-block">path</code> (ex.: <code className="code-block">{'{id}'}</code>). Parâmetros extras enviados em <code className="code-block">query</code> na chamada MCP também são encaminhados.
            </p>
          ) : (
            <div className="grid gap-3">
              {urlParams.map((p, idx) => (
                <div key={idx} className="grid gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)] p-3.5">
                  <div className="grid gap-2.5 sm:grid-cols-[120px_1fr_1fr_120px_auto]">
                    <FormField id={`p-in-${idx}`} label="Destino">
                      <select
                        className={SELECT_CLS}
                        value={p.in}
                        onChange={(e) =>
                          setUrlParams((rows) =>
                            rows.map((r, j) => (j === idx ? { ...r, in: e.target.value as 'path' | 'query', required: e.target.value === 'path' ? true : r.required } : r)),
                          )
                        }
                      >
                        <option value="query">Query (?k=v)</option>
                        <option value="path">Path ({'{k}'})</option>
                      </select>
                    </FormField>
                    <FormField id={`p-name-${idx}`} label="Nome na URL" required>
                      <Input
                        className="code-block"
                        placeholder={p.in === 'path' ? 'id' : 'page_size'}
                        value={p.name}
                        onChange={(e) => setUrlParams((rows) => rows.map((r, j) => (j === idx ? { ...r, name: e.target.value } : r)))}
                      />
                    </FormField>
                    <FormField id={`p-src-${idx}`} label="Chave no MCP" optional>
                      <Input
                        className="code-block"
                        placeholder={p.name || 'igual ao nome'}
                        value={p.sourceKey}
                        onChange={(e) => setUrlParams((rows) => rows.map((r, j) => (j === idx ? { ...r, sourceKey: e.target.value } : r)))}
                      />
                    </FormField>
                    <FormField id={`p-type-${idx}`} label="Tipo">
                      <select
                        className={SELECT_CLS}
                        value={p.type}
                        onChange={(e) =>
                          setUrlParams((rows) =>
                            rows.map((r, j) => (j === idx ? { ...r, type: e.target.value as UrlParamMapping['type'] } : r)),
                          )
                        }
                      >
                        <option value="string">string</option>
                        <option value="integer">integer</option>
                        <option value="number">number</option>
                        <option value="boolean">boolean</option>
                      </select>
                    </FormField>
                    <div className="flex items-end">
                      <IconButton aria-label="Remover parâmetro" onClick={() => setUrlParams((rows) => rows.filter((_, j) => j !== idx))}>
                        <Trash2 />
                      </IconButton>
                    </div>
                  </div>
                  <FormField id={`p-variable-${idx}`} label="Variable protegida" hint="Se selecionada, o agente não poderá informar este parâmetro.">
                    <select className={SELECT_CLS} value={p.variableName ?? ''} onChange={(e)=>setUrlParams(rows=>rows.map((r,j)=>j===idx?{...r,variableName:e.target.value||undefined,defaultValue:e.target.value?'':r.defaultValue,required:e.target.value?false:r.required}:r))}>
                      <option value="">Valor informado pelo agente / padrão literal</option>
                      {(storedValues.data??[]).filter(v=>v.kind==='variable').map(v=><option key={v.id} value={v.name}>{v.name}</option>)}
                    </select>
                  </FormField>
                  <div className="grid gap-2.5 sm:grid-cols-[1fr_180px_auto]">
                    <FormField id={`p-desc-${idx}`} label="Descrição para o agente" optional>
                      <Input
                        placeholder="Ex.: Quantidade de itens por página"
                        value={p.description}
                        onChange={(e) => setUrlParams((rows) => rows.map((r, j) => (j === idx ? { ...r, description: e.target.value } : r)))}
                      />
                    </FormField>
                    <FormField id={`p-def-${idx}`} label="Valor padrão" optional>
                      <Input
                        className="code-block"
                        placeholder="Opcional"
                        value={p.defaultValue}
                        disabled={Boolean(p.variableName)}
                        onChange={(e) => setUrlParams((rows) => rows.map((r, j) => (j === idx ? { ...r, defaultValue: e.target.value } : r)))}
                      />
                    </FormField>
                    <div className="flex flex-wrap items-end gap-4 pb-1.5">
                      <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-[var(--title)]">
                        <Checkbox
                          checked={p.required}
                          disabled={Boolean(p.variableName)}
                          onCheckedChange={(v) => setUrlParams((rows) => rows.map((r, j) => (j === idx ? { ...r, required: Boolean(v) } : r)))}
                        />
                        Obrigatório
                      </label>
                      {p.in === 'query' && (
                        <label
                          className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-[var(--title)]"
                          title="Aceita array de valores na chamada MCP e repete a chave na query string (ex.: ?id[]=1&id[]=2)"
                        >
                          <Checkbox
                            checked={Boolean(p.multiple)}
                            disabled={Boolean(p.variableName)}
                            onCheckedChange={(v) => setUrlParams((rows) => rows.map((r, j) => (j === idx ? { ...r, multiple: Boolean(v) } : r)))}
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
      </Panel>

      <Panel>
        <PanelHead
          title="Cabeçalhos padrões (Headers)"
          description="Digite um valor literal ou uma referência, como Bearer {{ variables.NOME }} ou Bearer {{ secrets.TOKEN }}. Referências são protegidas automaticamente ao salvar."
        >
          <Button type="button" variant="outline" size="sm" onClick={() => setHeaders((h) => [...h, { name: '', value: '', secret: true }])}>
            <Plus /> Adicionar header
          </Button>
        </PanelHead>
        <div className="grid gap-2.5 p-5">
          {storedValues.error && <p className="text-[12px] text-[var(--danger)]">Não foi possível carregar Secrets & Variables. Referências existentes permanecem preservadas.</p>}
          {headers.length === 0 ? (
            <p className="text-[13px] text-[var(--muted)]">
              Nenhum cabeçalho padrão configurado. Você pode adicionar credenciais aqui ou enviar cabeçalhos dinamicamente na chamada MCP.
            </p>
          ) : (
            headers.map((h, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <Input
                  aria-label="Nome do cabeçalho"
                  placeholder="Authorization"
                  className="code-block w-full sm:w-52"
                  value={h.name}
                  onChange={(e) => setHeaders((rows) => rows.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))}
                />
                <Input
                  aria-label="Valor do cabeçalho"
                  type={h.secret ? 'password' : 'text'}
                  disabled={Boolean(h.template)}
                  autoComplete="off"
                  placeholder={h.secret && h.valueSet ? '•••••••• (salvo — deixe vazio para manter)' : 'Bearer {{ variables.NOME }}'}
                  className="code-block min-w-48 flex-1"
                  value={h.value}
                  onChange={(e) => setHeaders((rows) => rows.map((r, j) => (j === i ? { ...r, value: e.target.value } : r)))}
                />
                <label className="flex cursor-pointer items-center gap-1.5 px-1 text-[12.5px] text-[var(--text)]" title="Quando marcado, o valor é mascarado e o agente não pode sobrescrevê-lo na chamada MCP">
                  <Checkbox
                    checked={h.secret}
                    disabled={Boolean(h.template)}
                    onCheckedChange={(v) => setHeaders((rows) => rows.map((r, j) => (j === i ? { ...r, secret: Boolean(v) } : r)))}
                  />
                  <Lock className="h-3 w-3 text-[var(--muted)]" aria-hidden="true" />
                  Segredo
                </label>
                <select aria-label="Inserir Secret ou Variable" className="h-8 max-w-56 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2 text-[12px] text-[var(--title)]" value="" onChange={e=>{const v=storedValues.data?.find(v=>v.id===e.target.value);if(v)setHeaders(rows=>rows.map((r,j)=>j===i?{...r,value:'',secret:true,template:(r.template??(r.name.toLowerCase()==='authorization'?'Bearer ':''))+'{{'+(v.kind==='secret'?'secrets':'variables')+'.'+v.name+'}}'}:r));}}>
                  <option value="">Inserir referência…</option>
                  {(storedValues.data??[]).map(v=><option key={v.id} value={v.id}>{v.kind === 'secret' ? 'Secret' : 'Variable'} · {v.name}</option>)}
                </select>
                {h.template && <div className="flex w-full items-center gap-2 pl-1"><Input aria-label="Template do header" className="code-block flex-1" value={h.template} onChange={e=>setHeaders(rows=>rows.map((r,j)=>j===i?{...r,template:e.target.value,value:'',secret:true}:r))} /><Button type="button" variant="outline" size="sm" onClick={()=>setHeaders(rows=>rows.map((r,j)=>j===i?{...r,template:undefined,value:'',valueSet:false}:r))}>Usar literal</Button></div>}
                <IconButton aria-label="Remover header" onClick={() => setHeaders((rows) => rows.filter((_, j) => j !== i))}>
                  <Trash2 />
                </IconButton>
              </div>
            ))
          )}
        </div>
      </Panel>

      <Panel>
        <PanelHead
          title="Chamadas prévias e posteriores"
          description="Veja o fluxo automático de autenticação da API e adicione ou remova requisições extras executadas antes ou depois deste endpoint."
        />
        <div className="grid gap-5 py-4">
          {serviceId && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-warm)]/50 px-3.5 py-2.5 text-[12.5px]">
              <div>
                <p className="font-medium text-[var(--title)]">
                  Pré-chamada automática da API (Autenticação OAuth / Token)
                </p>
                <p className="text-[var(--muted)]">
                  {useServiceAuth
                    ? 'Ativa: antes da requisição, o Plugway verifica/renova automaticamente o token configurado na API.'
                    : 'Desativada para este endpoint.'}
                </p>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-[var(--title)]">
                <Checkbox checked={useServiceAuth} onCheckedChange={(v) => setUseServiceAuth(Boolean(v))} />
                Usar autenticação da API
              </label>
            </div>
          )}

          {(
            [
              {
                key: 'pre' as const,
                title: 'Pré-chamadas extras (antes deste endpoint)',
                empty: 'Nenhuma pré-chamada extra configurada.',
                rows: preHooks,
                setRows: setPreHooks,
              },
              {
                key: 'post' as const,
                title: 'Pós-chamadas extras (após sucesso deste endpoint)',
                empty: 'Nenhuma pós-chamada extra configurada.',
                rows: postHooks,
                setRows: setPostHooks,
              },
            ] as const
          ).map((group) => {
            const candidates = (allEndpoints.data ?? []).filter((ep) => ep.id !== initial?.id);
            return (
              <div key={group.key} className="grid gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[13px] font-semibold text-[var(--title)]">{group.title}</h3>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={group.rows.length >= 5 || candidates.length === 0}
                    onClick={() =>
                      group.setRows((prev) => [
                        ...prev,
                        {
                          id: `${group.key}-${Date.now()}-${prev.length}`,
                          endpointId: candidates[0]?.id ?? '',
                          label: '',
                          onError: group.key === 'pre' ? 'abort' : 'continue',
                        },
                      ])
                    }
                  >
                    <Plus /> Adicionar {group.key === 'pre' ? 'pré-chamada' : 'pós-chamada'}
                  </Button>
                </div>

                {group.rows.length === 0 ? (
                  <p className="text-[12.5px] text-[var(--muted)]">{group.empty}</p>
                ) : (
                  <div className="grid gap-2">
                    {group.rows.map((step, idx) => (
                      <div
                        key={step.id}
                        className="grid items-center gap-2 border-b border-[var(--border)] pb-2.5 sm:grid-cols-[1fr_200px_150px_auto]"
                      >
                        <select
                          aria-label="Endpoint auxiliar"
                          className={SELECT_CLS}
                          value={step.endpointId}
                          onChange={(e) =>
                            group.setRows((prev) =>
                              prev.map((r, j) => (j === idx ? { ...r, endpointId: e.target.value } : r)),
                            )
                          }
                        >
                          <option value="">Selecione um endpoint…</option>
                          {candidates.map((ep) => (
                            <option key={ep.id} value={ep.id}>
                              [{ep.method}] {ep.name} ({ep.slug})
                            </option>
                          ))}
                        </select>
                        <Input
                          aria-label="Rótulo da etapa"
                          placeholder="Rótulo opcional (ex.: Validar sessão)"
                          value={step.label ?? ''}
                          onChange={(e) =>
                            group.setRows((prev) =>
                              prev.map((r, j) => (j === idx ? { ...r, label: e.target.value } : r)),
                            )
                          }
                        />
                        <select
                          aria-label="Comportamento em erro"
                          className={SELECT_CLS}
                          value={step.onError}
                          onChange={(e) =>
                            group.setRows((prev) =>
                              prev.map((r, j) =>
                                j === idx ? { ...r, onError: e.target.value as 'abort' | 'continue' } : r,
                              ),
                            )
                          }
                        >
                          <option value="abort">Se falhar: abortar</option>
                          <option value="continue">Se falhar: continuar</option>
                        </select>
                        <IconButton
                          aria-label="Remover chamada extra"
                          onClick={() => group.setRows((prev) => prev.filter((_, j) => j !== idx))}
                        >
                          <Trash2 />
                        </IconButton>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Panel>

      <div className="grid gap-5 lg:grid-cols-2">
        <SchemaEditor
          id="ep-input-schema"
          title="Schema de Input (Corpo da Requisição)"
          description={
            method === 'GET'
              ? 'Chamadas GET não enviam corpo HTTP (use Parâmetros de URL acima). Deixe vazio para GET.'
              : 'O corpo enviado na chamada é validado contra este JSON Schema antes da requisição.'
          }
          value={inputSchemaText}
          onChange={setInputSchemaText}
          error={errors.inputSchema}
          placeholder={`{\n  "type": "object",\n  "required": ["clienteId", "valor"],\n  "properties": {\n    "clienteId": { "type": "string" },\n    "valor": { "type": "number", "minimum": 0 }\n  }\n}`}
        />
        <SchemaEditor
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
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
        <p className="flex items-center gap-1.5 text-[12.5px] text-[var(--muted)]">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Cabeçalhos ficam cifrados (AES-256-GCM) e URLs internas são bloqueadas.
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
        servicesApi.reload();
      }}
    />
    </>
  );
}
