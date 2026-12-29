'use client';

import { SearchSelect } from '@/components/ui/search-select';

import { useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  GitBranch,
  KeyRound,
  Lock,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { HttpMethodBadge } from '@/components/status';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type {
  EndpointHookExtract,
  EndpointHookStep,
  RestEndpointSummary,
  RestServiceSummary,
} from '@/lib/types';
import { cn } from '@/lib/utils';

const SELECT_CLS =
  'h-8 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-2 text-[12.5px] text-[var(--title)] outline-none focus-visible:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]';

export interface EditableHookStep extends EndpointHookStep {
  /** Texto JSON editável do corpo da chamada auxiliar (convertido no submit). */
  bodyText?: string;
}

export function toEditableHooks(steps: EndpointHookStep[] | undefined): EditableHookStep[] {
  return (steps ?? []).map((s) => ({
    ...s,
    params: s.params ?? {},
    extract: s.extract ?? [],
    bodyText: s.body !== undefined ? JSON.stringify(s.body, null, 2) : '',
  }));
}

export function serializeEditableHooks(steps: EditableHookStep[]): EndpointHookStep[] {
  return steps
    .filter((s) => Boolean(s.endpointId))
    .map((s) => {
      const cleanParams: Record<string, string> = {};
      for (const [k, v] of Object.entries(s.params ?? {})) {
        if (k.trim()) cleanParams[k.trim()] = v;
      }
      let parsedBody: unknown = undefined;
      const rawBody = s.bodyText?.trim() ?? '';
      if (rawBody) {
        try {
          parsedBody = JSON.parse(rawBody);
        } catch {
          throw new Error(`Corpo JSON inválido na etapa "${s.label || 'chamada auxiliar'}".`);
        }
      }
      const cleanExtract = (s.extract ?? [])
        .filter((e) => e.fromPath.trim() && e.targetName.trim())
        .map((e) => ({
          fromPath: e.fromPath.trim(),
          target: e.target,
          targetName: e.targetName.trim(),
          prefix: e.prefix ?? '',
          secret: e.secret ?? true,
        }));
      return {
        id: s.id,
        endpointId: s.endpointId,
        label: s.label?.trim() ?? '',
        onError: s.onError,
        params: cleanParams,
        ...(parsedBody !== undefined ? { body: parsedBody } : {}),
        extract: cleanExtract,
      };
    });
}

function HookStepEditor({
  phase,
  step,
  index,
  total,
  candidates,
  expanded,
  onToggleExpand,
  onChange,
  onMove,
  onRemove,
}: {
  phase: 'pre' | 'post';
  step: EditableHookStep;
  index: number;
  total: number;
  candidates: RestEndpointSummary[];
  expanded: boolean;
  onToggleExpand: () => void;
  onChange: (next: EditableHookStep) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}) {
  const targetEp = candidates.find((c) => c.id === step.endpointId) ?? null;
  const paramEntries = Object.entries(step.params ?? {});
  const extracts = step.extract ?? [];
  const allowsBody = !targetEp || targetEp.method !== 'GET';

  function updateParam(idx: number, key: string, val: string) {
    const entries = [...paramEntries];
    entries[idx] = [key, val];
    onChange({ ...step, params: Object.fromEntries(entries) });
  }

  function addParam() {
    const entries = [...paramEntries, ['', '']];
    onChange({ ...step, params: Object.fromEntries(entries) });
  }

  function removeParam(idx: number) {
    const entries = paramEntries.filter((_, i) => i !== idx);
    onChange({ ...step, params: Object.fromEntries(entries) });
  }

  function addExtract(preset?: EndpointHookExtract) {
    onChange({
      ...step,
      extract: [
        ...extracts,
        preset ?? { fromPath: '', target: 'header', targetName: '', prefix: '', secret: true },
      ],
    });
  }

  function updateExtract(idx: number, patch: Partial<EndpointHookExtract>) {
    onChange({
      ...step,
      extract: extracts.map((e, i) => (i === idx ? { ...e, ...patch } : e)),
    });
  }

  function removeExtract(idx: number) {
    onChange({
      ...step,
      extract: extracts.filter((_, i) => i !== idx),
    });
  }

  const configSummary: string[] = [];
  if (paramEntries.filter(([k]) => k.trim()).length > 0) {
    configSummary.push(`${paramEntries.filter(([k]) => k.trim()).length} param(s)`);
  }
  if (step.bodyText?.trim()) configSummary.push('body JSON');
  if (phase === 'pre' && extracts.filter((e) => e.fromPath.trim() && e.targetName.trim()).length > 0) {
    configSummary.push(`${extracts.filter((e) => e.fromPath.trim() && e.targetName.trim()).length} extração(ões)`);
  }

  return (
    <div className="rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)]/65">
      {/* Cabeçalho / linha principal da etapa */}
      <div className="grid items-center gap-2 p-3 sm:grid-cols-[auto_1fr_190px_145px_auto]">
        <div className="flex items-center gap-1">
          <span className="grid size-6 place-items-center rounded-full bg-[var(--surface-warm)] text-[11px] font-semibold text-[var(--title)]">
            {index + 1}
          </span>
          <div className="flex flex-col">
            <button
              type="button"
              disabled={index === 0}
              onClick={() => onMove(-1)}
              aria-label="Mover etapa para cima"
              className="cursor-pointer rounded p-0.5 text-[var(--muted)] hover:text-[var(--title)] disabled:opacity-30"
            >
              <ArrowUp className="h-3 w-3" />
            </button>
            <button
              type="button"
              disabled={index === total - 1}
              onClick={() => onMove(1)}
              aria-label="Mover etapa para baixo"
              className="cursor-pointer rounded p-0.5 text-[var(--muted)] hover:text-[var(--title)] disabled:opacity-30"
            >
              <ArrowDown className="h-3 w-3" />
            </button>
          </div>
        </div>

        <SearchSelect
          aria-label="Endpoint auxiliar"
          className={SELECT_CLS}
          value={step.endpointId}
          onValueChange={(nextValue) => onChange({ ...step, endpointId: nextValue })}
        >
          <option value="">Selecione um endpoint…</option>
          {candidates.map((ep) => (
            <option key={ep.id} value={ep.id}>
              [{ep.method}] {ep.name} {ep.service?.name ? `· ${ep.service.name}` : ''} ({ep.slug})
            </option>
          ))}
        </SearchSelect>

        <Input
          aria-label="Rótulo da etapa"
          placeholder="Rótulo (ex.: Gerar token)"
          value={step.label ?? ''}
          onChange={(e) => onChange({ ...step, label: e.target.value })}
        />

        <SearchSelect
          aria-label="Comportamento em erro"
          className={SELECT_CLS}
          value={step.onError}
          onValueChange={(nextValue) => onChange({ ...step, onError: nextValue as 'abort' | 'continue' })}
        >
          <option value="abort">Se falhar: abortar</option>
          <option value="continue">Se falhar: continuar</option>
        </SearchSelect>

        <div className="flex items-center justify-end gap-1">
          <Button
            type="button"
            variant={expanded ? 'secondary' : 'outline'}
            size="sm"
            onClick={onToggleExpand}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Configurar
            {expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </Button>
          <IconButton
            size="sm"
            aria-label="Remover etapa"
            className="hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
            onClick={onRemove}
          >
            <Trash2 />
          </IconButton>
        </div>
      </div>

      {/* Resumo compacto quando recolhido */}
      {!expanded && configSummary.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] px-3 py-2 text-[11.5px] text-[var(--muted)]">
          <span>Configurado:</span>
          {configSummary.map((item) => (
            <Badge key={item} variant="outline">
              {item}
            </Badge>
          ))}
        </div>
      )}

      {/* Painel completo de configuração da pré/pós-chamada */}
      {expanded && (
        <div className="grid gap-4 border-t border-[var(--border)] bg-[var(--surface)] p-4">
          {targetEp && (
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--muted)]">
              <HttpMethodBadge method={targetEp.method} />
              <span className="code-block truncate text-[var(--title)]">{targetEp.url}</span>
              {!targetEp.enabled && <Badge variant="warning">Endpoint em rascunho (será ignorado até ativar)</Badge>}
            </div>
          )}

          {/* 1. Parâmetros enviados à chamada auxiliar */}
          <div className="grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[12.5px] font-semibold text-[var(--title)]">
                  Parâmetros enviados à {phase === 'pre' ? 'pré-chamada' : 'pós-chamada'}
                </p>
                <p className="text-[11.5px] text-[var(--muted)]">
                  Use valor fixo ou <code className="code-block">{'{{input.campo}}'}</code> para repassar dados da chamada principal.
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={addParam}>
                <Plus className="h-3 w-3" /> Parâmetro
              </Button>
            </div>
            {paramEntries.length > 0 && (
              <div className="grid gap-2">
                {paramEntries.map(([k, v], i) => (
                  <div key={i} className="grid items-center gap-2 sm:grid-cols-[200px_1fr_auto]">
                    <Input
                      aria-label="Chave do parâmetro"
                      className="code-block"
                      placeholder="Ex.: accountId"
                      value={k}
                      onChange={(e) => updateParam(i, e.target.value, v)}
                    />
                    <Input
                      aria-label="Valor do parâmetro"
                      className="code-block"
                      placeholder="Valor fixo ou {{input.id}}"
                      value={v}
                      onChange={(e) => updateParam(i, k, e.target.value)}
                    />
                    <IconButton size="sm" aria-label="Remover parâmetro" onClick={() => removeParam(i)}>
                      <Trash2 />
                    </IconButton>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 2. Corpo JSON opcional (se método aceita body) */}
          {allowsBody && (
            <FormField
              id={`hook-body-${step.id}`}
              label={`Corpo JSON da ${phase === 'pre' ? 'pré-chamada' : 'pós-chamada'}`}
              optional
              hint="Opcional. Aceita placeholders como {{input.clienteId}} dentro de strings."
            >
              <Textarea
                rows={3}
                className="code-block text-[12px]"
                placeholder={'{\n  "grant_type": "client_credentials"\n}'}
                value={step.bodyText ?? ''}
                onChange={(e) => onChange({ ...step, bodyText: e.target.value })}
              />
            </FormField>
          )}

          {/* 3. Extrações da resposta da pré-chamada -> chamada principal */}
          {phase === 'pre' && (
            <div className="grid gap-2.5 border-t border-[var(--border)] pt-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-[12.5px] font-semibold text-[var(--title)]">
                    Usar resposta da pré-chamada na chamada principal
                  </p>
                  <p className="text-[11.5px] text-[var(--muted)]">
                    Extraia um campo JSON do retorno (ex.: <code className="code-block">access_token</code> ou{' '}
                    <code className="code-block">data.sessionId</code>) e injete em um header, query, path ou body.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={extracts.length >= 10}
                    onClick={() =>
                      addExtract({
                        fromPath: 'access_token',
                        target: 'header',
                        targetName: 'Authorization',
                        prefix: 'Bearer ',
                        secret: true,
                      })
                    }
                  >
                    <Sparkles className="h-3 w-3" /> Preset Bearer Token
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={extracts.length >= 10}
                    onClick={() => addExtract()}
                  >
                    <Plus className="h-3 w-3" /> Extrair campo
                  </Button>
                </div>
              </div>

              {extracts.length === 0 ? (
                <p className="text-[12px] text-[var(--muted)]">
                  Nenhuma extração configurada (a pré-chamada será apenas executada antes, sem injetar campos).
                </p>
              ) : (
                <div className="grid gap-2">
                  {extracts.map((ext, i) => (
                    <div
                      key={i}
                      className="grid items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-footer)]/60 p-2.5 lg:grid-cols-[1fr_auto_120px_1fr_115px_auto_auto]"
                    >
                      <Input
                        aria-label="Caminho JSON na resposta"
                        className="code-block"
                        placeholder="data.access_token"
                        value={ext.fromPath}
                        onChange={(e) => updateExtract(i, { fromPath: e.target.value })}
                      />
                      <ArrowRight className="hidden h-3.5 w-3.5 text-[var(--muted)] lg:block" aria-hidden="true" />
                      <SearchSelect
                        aria-label="Destino na chamada principal"
                        className={SELECT_CLS}
                        value={ext.target}
                        onValueChange={(nextValue) =>
                          updateExtract(i, { target: nextValue as EndpointHookExtract['target'] })
                        }
                      >
                        <option value="header">Header</option>
                        <option value="query">Query</option>
                        <option value="path">Path</option>
                        <option value="body">Body</option>
                      </SearchSelect>
                      <Input
                        aria-label="Nome no destino"
                        className="code-block"
                        placeholder={ext.target === 'header' ? 'Authorization' : 'token'}
                        value={ext.targetName}
                        onChange={(e) => updateExtract(i, { targetName: e.target.value })}
                      />
                      <Input
                        aria-label="Prefixo opcional"
                        className="code-block"
                        placeholder="Bearer "
                        title="Prefixo opcional concatenado antes do valor extraído"
                        value={ext.prefix ?? ''}
                        onChange={(e) => updateExtract(i, { prefix: e.target.value })}
                      />
                      <label
                        className="flex cursor-pointer items-center gap-1.5 text-[12px] text-[var(--title)]"
                        title="Protege o valor extraído para que nunca vaze em logs ou respostas"
                      >
                        <Checkbox
                          checked={ext.secret ?? true}
                          onCheckedChange={(v) => updateExtract(i, { secret: Boolean(v) })}
                        />
                        <Lock className="h-3 w-3 text-[var(--muted)]" aria-hidden="true" />
                        Segredo
                      </label>
                      <IconButton size="sm" aria-label="Remover extração" onClick={() => removeExtract(i)}>
                        <Trash2 />
                      </IconButton>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Card completo de configuração de Pré-chamadas e Pós-chamadas na edição de Endpoint.
 */
export function RestEndpointHooksCard({
  currentEndpointId,
  selectedService,
  isOwnServiceAuthEndpoint,
  useServiceAuth,
  onUseServiceAuthChange,
  onOpenServiceAuth,
  allEndpoints,
  preHooks,
  postHooks,
  onPreHooksChange,
  onPostHooksChange,
}: {
  currentEndpointId?: string;
  selectedService: RestServiceSummary | null;
  isOwnServiceAuthEndpoint: boolean;
  useServiceAuth: boolean;
  onUseServiceAuthChange: (v: boolean) => void;
  onOpenServiceAuth: () => void;
  allEndpoints: RestEndpointSummary[];
  preHooks: EditableHookStep[];
  postHooks: EditableHookStep[];
  onPreHooksChange: (next: EditableHookStep[]) => void;
  onPostHooksChange: (next: EditableHookStep[]) => void;
}) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const candidates = allEndpoints.filter((ep) => ep.id !== currentEndpointId);

  function toggleExpanded(id: string) {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function addStep(phase: 'pre' | 'post') {
    const id = `${phase}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newStep: EditableHookStep = {
      id,
      endpointId: candidates[0]?.id ?? '',
      label: '',
      onError: phase === 'pre' ? 'abort' : 'continue',
      params: {},
      bodyText: '',
      extract: [],
    };
    if (phase === 'pre') onPreHooksChange([...preHooks, newStep]);
    else onPostHooksChange([...postHooks, newStep]);
    setExpandedIds((prev) => new Set(prev).add(id));
  }

  function moveStep(rows: EditableHookStep[], setRows: (n: EditableHookStep[]) => void, idx: number, dir: -1 | 1) {
    const target = idx + dir;
    if (target < 0 || target >= rows.length) return;
    const copy = [...rows];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    setRows(copy);
  }

  const hasConfiguredApiAuth = Boolean(selectedService?.auth && selectedService.auth.type !== 'none');

  return (
    <section className="overflow-hidden rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface-muted)]/45 px-5 py-3.5">
        <div className="flex items-start gap-2.5">
          <GitBranch className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
          <div>
            <h2 className="text-[14.5px] font-semibold text-[var(--title)]">
              Fluxo de execução — Pré-chamadas e Pós-chamadas
            </h2>
            <p className="mt-0.5 text-[12.5px] text-[var(--muted)]">
              Configure a autenticação prévia da API e adicione chamadas extras antes ou depois deste endpoint, injetando
              campos da resposta no header, query, path ou body.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Badge variant={preHooks.length > 0 || (hasConfiguredApiAuth && useServiceAuth) ? 'highlight' : 'neutral'}>
            {preHooks.length + (hasConfiguredApiAuth && useServiceAuth && !isOwnServiceAuthEndpoint ? 1 : 0)} pré
          </Badge>
          <Badge variant={postHooks.length > 0 ? 'info' : 'neutral'}>{postHooks.length} pós</Badge>
        </div>
      </div>

      <div className="grid gap-5 p-5">
        {/* Pré-chamada automática de Autenticação da API */}
        {selectedService && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-warm)]/45 px-4 py-3 text-[12.5px]">
            <div className="flex items-start gap-2.5">
              <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" />
              <div>
                <p className="font-semibold text-[var(--title)]">
                  Pré-chamada automática · Autenticação da API ({selectedService.name})
                </p>
                {isOwnServiceAuthEndpoint ? (
                  <p className="mt-0.5 text-[var(--muted)]">
                    Este endpoint é o gerador de token da própria API (herança desabilitada automaticamente para evitar loop).
                  </p>
                ) : hasConfiguredApiAuth ? (
                  <p className="mt-0.5 text-[var(--muted)]">
                    {useServiceAuth
                      ? selectedService.auth!.type === 'bearer_token'
                        ? `Ativa (Bearer Token · header ${selectedService.auth!.headerName}). O Plugway injeta o token automaticamente antes da chamada.`
                        : `Ativa (${selectedService.auth!.type === 'custom_token' ? 'Token gerenciado' : 'OAuth 2.0'} · header ${selectedService.auth!.headerName}). O Plugway verifica e renova o token automaticamente antes da chamada.`
                      : 'Desativada para este endpoint.'}
                  </p>
                ) : (
                  <p className="mt-0.5 text-[var(--muted)]">
                    Nenhuma autenticação (Bearer Token / OAuth) configurada nesta API ainda.
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {!isOwnServiceAuthEndpoint && (
                <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-[var(--title)]">
                  <Checkbox checked={useServiceAuth} onCheckedChange={(v) => onUseServiceAuthChange(Boolean(v))} />
                  Herdar auth da API
                </label>
              )}
              <Button type="button" variant="outline" size="sm" onClick={onOpenServiceAuth}>
                <KeyRound className="h-3.5 w-3.5" />
                {hasConfiguredApiAuth ? 'Configurar auth da API' : 'Configurar OAuth / Token'}
              </Button>
            </div>
          </div>
        )}

        {/* Pré-chamadas extras */}
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[13.5px] font-semibold text-[var(--title)]">
                1. Pré-chamadas extras (antes deste endpoint)
              </h3>
              <p className="text-[12px] text-[var(--muted)]">
                Execute outro endpoint antes (ex.: gerar sessão/token, consultar contexto) e injete campos do retorno nesta requisição.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={preHooks.length >= 5 || candidates.length === 0}
              onClick={() => addStep('pre')}
            >
              <Plus /> Adicionar pré-chamada
            </Button>
          </div>

          {preHooks.length === 0 ? (
            <p
              className={cn(
                'rounded-[var(--radius-control)] border border-dashed border-[var(--border)] px-4 py-3 text-[12.5px] text-[var(--muted)]',
              )}
            >
              {candidates.length === 0
                ? 'Cadastre pelo menos outro endpoint para usá-lo como pré-chamada.'
                : 'Nenhuma pré-chamada extra configurada. Clique em "Adicionar pré-chamada" para configurar uma.'}
            </p>
          ) : (
            <div className="grid gap-2.5">
              {preHooks.map((step, idx) => (
                <HookStepEditor
                  key={step.id}
                  phase="pre"
                  step={step}
                  index={idx}
                  total={preHooks.length}
                  candidates={candidates}
                  expanded={expandedIds.has(step.id)}
                  onToggleExpand={() => toggleExpanded(step.id)}
                  onChange={(next) => onPreHooksChange(preHooks.map((r, j) => (j === idx ? next : r)))}
                  onMove={(dir) => moveStep(preHooks, onPreHooksChange, idx, dir)}
                  onRemove={() => onPreHooksChange(preHooks.filter((_, j) => j !== idx))}
                />
              ))}
            </div>
          )}
        </div>

        {/* Pós-chamadas extras */}
        <div className="grid gap-3 border-t border-[var(--border)] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[13.5px] font-semibold text-[var(--title)]">
                2. Pós-chamadas extras (após sucesso 2xx)
              </h3>
              <p className="text-[12px] text-[var(--muted)]">
                Dispare endpoints complementares depois que a chamada principal for concluída com sucesso.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={postHooks.length >= 5 || candidates.length === 0}
              onClick={() => addStep('post')}
            >
              <Plus /> Adicionar pós-chamada
            </Button>
          </div>

          {postHooks.length === 0 ? (
            <p className="rounded-[var(--radius-control)] border border-dashed border-[var(--border)] px-4 py-3 text-[12.5px] text-[var(--muted)]">
              Nenhuma pós-chamada extra configurada.
            </p>
          ) : (
            <div className="grid gap-2.5">
              {postHooks.map((step, idx) => (
                <HookStepEditor
                  key={step.id}
                  phase="post"
                  step={step}
                  index={idx}
                  total={postHooks.length}
                  candidates={candidates}
                  expanded={expandedIds.has(step.id)}
                  onToggleExpand={() => toggleExpanded(step.id)}
                  onChange={(next) => onPostHooksChange(postHooks.map((r, j) => (j === idx ? next : r)))}
                  onMove={(dir) => moveStep(postHooks, onPostHooksChange, idx, dir)}
                  onRemove={() => onPostHooksChange(postHooks.filter((_, j) => j !== idx))}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
