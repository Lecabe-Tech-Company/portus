'use client';

import { ArrowDown, ArrowUp, ChevronDown, KeyRound, Plus, Trash2 } from 'lucide-react';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { Textarea } from '@/components/ui/textarea';
import type { EndpointHookExtract, RestEndpointSummary } from '@/lib/types';
import { cn } from '@/lib/utils';
import { FIELD, removeAt, replaceAt, SELECT } from './draft';
import { EMPTY_EXTRACT, TOKEN_EXTRACT, type EditableHookStep } from './hook-steps';

/** Limite do servidor por etapa. */
const MAX_EXTRACTS = 10;
const TARGET_LABEL: Record<EndpointHookExtract['target'], string> = { header: 'Cabeçalho', query: 'Busca', path: 'Caminho', body: 'Corpo' };

type Phase = 'pre' | 'post';

function StepParams({ step, onChange }: { step: EditableHookStep; onChange: (patch: Partial<EditableHookStep>) => void }) {
  const entries = Object.entries(step.params ?? {});
  const save = (next: [string, string][]) => onChange({ params: Object.fromEntries(next) });
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-[13px] leading-5"><strong className="text-[var(--title)]">Valores enviados.</strong> <span className="text-[var(--muted)]">Fixos ou vindos da chamada principal, como {'{{input.id}}'}.</span></p>
        <Button type="button" variant="outline" size="sm" className="max-lg:h-10" onClick={() => save([...entries, ['', '']])}><Plus aria-hidden="true" /> Valor</Button>
      </div>
      <ul className="mt-2 grid gap-2">
        {entries.map(([key, value], index) => (
          <li key={index} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] gap-2">
            <Input aria-label="Nome do valor" className={`${FIELD} font-mono`} placeholder="accountId" value={key} onChange={(event) => save(entries.map((entry, at) => (at === index ? [event.target.value, value] : entry)))} />
            <Input aria-label={`Conteúdo de ${key || 'valor'}`} className={`${FIELD} font-mono`} placeholder="{{input.id}}" value={value} onChange={(event) => save(entries.map((entry, at) => (at === index ? [key, event.target.value] : entry)))} />
            <IconButton type="button" className="max-lg:size-10" aria-label={`Tirar ${key || 'valor'}`} onClick={() => save(removeAt(entries, index))}><Trash2 aria-hidden="true" /></IconButton>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StepExtracts({ step, onChange }: { step: EditableHookStep; onChange: (patch: Partial<EditableHookStep>) => void }) {
  const extracts = step.extract ?? [];
  const full = extracts.length >= MAX_EXTRACTS;
  const change = (index: number, patch: Partial<EndpointHookExtract>) => onChange({ extract: replaceAt(extracts, index, patch) });
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 text-[13px] leading-5"><strong className="text-[var(--title)]">O que levar da resposta.</strong> <span className="text-[var(--muted)]">Um campo do retorno, como data.token, entra na chamada principal.</span></p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="ghost" size="sm" className="max-lg:h-10" disabled={full} onClick={() => onChange({ extract: [...extracts, TOKEN_EXTRACT] })}><KeyRound aria-hidden="true" /> Token de acesso</Button>
          <Button type="button" variant="outline" size="sm" className="max-lg:h-10" disabled={full} onClick={() => onChange({ extract: [...extracts, EMPTY_EXTRACT] })}><Plus aria-hidden="true" /> Campo</Button>
        </div>
      </div>
      <ul className="mt-2 grid gap-2">
        {extracts.map((extract, index) => (
          <li key={index} className="grid grid-cols-2 items-center gap-2 xl:grid-cols-[minmax(0,2fr)_128px_minmax(0,2fr)_minmax(0,1fr)_96px_32px]">
            <Input aria-label="Campo da resposta" className={`${FIELD} font-mono`} placeholder="data.access_token" value={extract.fromPath} onChange={(event) => change(index, { fromPath: event.target.value })} />
            <SearchSelect aria-label="Para onde vai" className={SELECT} value={extract.target} onValueChange={(target) => change(index, { target: target as EndpointHookExtract['target'] })}>
              {Object.entries(TARGET_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </SearchSelect>
            <Input aria-label="Nome no destino" className={`${FIELD} font-mono`} placeholder={extract.target === 'header' ? 'Authorization' : 'token'} value={extract.targetName} onChange={(event) => change(index, { targetName: event.target.value })} />
            <Input aria-label="Texto antes do valor" title="Entra antes do valor, como Bearer e um espaço" className={`${FIELD} font-mono`} placeholder="Bearer " value={extract.prefix ?? ''} onChange={(event) => change(index, { prefix: event.target.value })} />
            <label className="flex items-center gap-2 text-[13px] text-[var(--title)] max-lg:min-h-10" title="O valor nunca aparece nos registros nem nas respostas"><Checkbox checked={extract.secret ?? true} onCheckedChange={(value) => change(index, { secret: value === true })} /> Esconder</label>
            <IconButton type="button" className="max-xl:justify-self-end max-lg:size-10" aria-label={`Tirar ${extract.targetName || 'campo'}`} onClick={() => onChange({ extract: removeAt(extracts, index) })}><Trash2 aria-hidden="true" /></IconButton>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Uma chamada auxiliar: qual endpoint, o que acontece se falhar e o que ela envia ou devolve. */
export function HookStepEditor({ phase, step, position, total, candidates, open, onToggle, onChange, onMove, onRemove }: {
  phase: Phase;
  step: EditableHookStep;
  position: number;
  total: number;
  candidates: RestEndpointSummary[];
  open: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<EditableHookStep>) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
}) {
  const target = candidates.find((candidate) => candidate.id === step.endpointId);
  const name = step.label || target?.name || `etapa ${position + 1}`;
  return (
    <li className="border-t border-[var(--border)] py-3">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_176px_auto]">
        <SearchSelect aria-label="Endpoint da etapa" className={SELECT} value={step.endpointId} onValueChange={(endpointId) => onChange({ endpointId })}>
          <option value="">Escolha um endpoint</option>
          {candidates.map((candidate) => <option key={candidate.id} value={candidate.id}>{[`${candidate.method} ${candidate.name}`, candidate.service?.name].filter(Boolean).join(', ')}</option>)}
        </SearchSelect>
        <Input aria-label="Nome da etapa" className={FIELD} placeholder="Nome, como Gerar token" value={step.label ?? ''} onChange={(event) => onChange({ label: event.target.value })} />
        <SearchSelect aria-label="Se falhar" className={SELECT} value={step.onError} onValueChange={(onError) => onChange({ onError: onError as EditableHookStep['onError'] })}>
          <option value="abort">Se falhar, para tudo</option>
          <option value="continue">Se falhar, continua</option>
        </SearchSelect>
        <div className="flex items-center justify-end gap-1">
          {total > 1 && (
            <>
              <IconButton type="button" className="max-lg:size-10" disabled={position === 0} aria-label={`Subir ${name}`} onClick={() => onMove(-1)}><ArrowUp aria-hidden="true" /></IconButton>
              <IconButton type="button" className="max-lg:size-10" disabled={position === total - 1} aria-label={`Descer ${name}`} onClick={() => onMove(1)}><ArrowDown aria-hidden="true" /></IconButton>
            </>
          )}
          <Button type="button" variant="outline" className="max-lg:h-10" aria-expanded={open} onClick={onToggle}>Detalhes <ChevronDown className={cn('transition-transform', open && 'rotate-180')} aria-hidden="true" /></Button>
          <IconButton type="button" className="max-lg:size-10" aria-label={`Tirar ${name}`} onClick={onRemove}><Trash2 aria-hidden="true" /></IconButton>
        </div>
      </div>
      {target && !target.enabled && <p className="mt-2 text-[13px] text-[var(--warning)]">{target.name} é rascunho. A etapa só roda depois que ele for ativado.</p>}
      {open && (
        <div className="mt-3 grid gap-6 rounded-[var(--radius-tile)] bg-[var(--tile)] p-4">
          <StepParams step={step} onChange={onChange} />
          {target?.method !== 'GET' && (
            <FormField id={`hook-body-${step.id}`} label="Corpo em JSON" optional hint="Aceita {{input.campo}} dentro dos textos.">
              <Textarea rows={4} spellCheck={false} className="code-block" placeholder={'{ "grant_type": "client_credentials" }'} value={step.bodyText ?? ''} onChange={(event) => onChange({ bodyText: event.target.value })} />
            </FormField>
          )}
          {phase === 'pre' && <StepExtracts step={step} onChange={onChange} />}
        </div>
      )}
    </li>
  );
}
