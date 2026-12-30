'use client';

import { useState } from 'react';
import { KeyRound, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import type { RestEndpointSummary, RestServiceSummary } from '@/lib/types';
import { removeAt, replaceAt, type EndpointDraft, type PatchDraft } from './draft';
import { HookStepEditor } from './hook-step-editor';
import type { EditableHookStep } from './hook-steps';
import { FormSection } from './section';

/** Limite do servidor por fase. */
const MAX_STEPS = 5;

function HookList({ phase, steps, candidates, onChange }: { phase: 'pre' | 'post'; steps: EditableHookStep[]; candidates: RestEndpointSummary[]; onChange: (steps: EditableHookStep[]) => void }) {
  const [openId, setOpenId] = useState('');
  const before = phase === 'pre';

  function add() {
    const id = `${phase}-${crypto.randomUUID().slice(0, 8)}`;
    onChange([...steps, { id, endpointId: '', label: '', onError: before ? 'abort' : 'continue', params: {}, bodyText: '', extract: [] }]);
    setOpenId(id);
  }

  function move(index: number, direction: -1 | 1) {
    const next = [...steps];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    onChange(next);
  }

  return (
    <FormSection title={before ? 'Antes' : 'Depois'} description={before ? 'Chama outro endpoint primeiro, por exemplo para gerar um token, e usa a resposta aqui.' : 'Chama outro endpoint quando este dá certo.'}
      actions={<Button type="button" variant="outline" className="max-lg:h-10" disabled={steps.length >= MAX_STEPS || !candidates.length} onClick={add}><Plus aria-hidden="true" /> Etapa</Button>}>
      {!steps.length && <p className="border-t border-[var(--border)] py-4 text-[13px] text-[var(--muted)]">{candidates.length ? 'Nenhuma etapa.' : 'Crie outro endpoint para poder usar aqui.'}</p>}
      <ol>
        {steps.map((step, index) => (
          <HookStepEditor key={step.id} phase={phase} step={step} position={index} total={steps.length} candidates={candidates} open={openId === step.id} onToggle={() => setOpenId(openId === step.id ? '' : step.id)}
            onChange={(patch) => onChange(replaceAt(steps, index, patch))} onMove={(direction) => move(index, direction)} onRemove={() => onChange(removeAt(steps, index))} />
        ))}
      </ol>
    </FormSection>
  );
}

function authText(service: RestServiceSummary, isTokenSource: boolean, inherits: boolean) {
  if (isTokenSource) return 'Este endpoint gera o token da própria API, então não usa a autenticação dela.';
  if (!service.auth || service.auth.type === 'none') return `${service.name} ainda não tem autenticação configurada.`;
  if (!inherits) return 'Desligada neste endpoint.';
  return service.auth.type === 'bearer_token' ? `O token fixo vai no cabeçalho ${service.auth.headerName}.` : `O Plugway confere o token, renova se precisar e envia no cabeçalho ${service.auth.headerName}.`;
}

/** O que roda em volta da chamada: a autenticação da API e as etapas auxiliares. */
export function FlowTab({ draft, patch, service, isTokenSource, candidates, onOpenAuth }: {
  draft: EndpointDraft;
  patch: PatchDraft;
  service: RestServiceSummary | null;
  isTokenSource: boolean;
  candidates: RestEndpointSummary[];
  onOpenAuth: () => void;
}) {
  return (
    <div className="grid gap-8">
      {service && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[var(--radius-card)] bg-[var(--tile)] p-4">
          <KeyRound className="size-5 shrink-0 text-[var(--title)]" aria-hidden="true" />
          <div className="min-w-0 flex-1 basis-56 text-[13px] leading-5"><strong id="ep-inherit" className="block text-[14px] text-[var(--title)]">Autenticação de {service.name}</strong>{authText(service, isTokenSource, draft.useServiceAuth)}</div>
          {!isTokenSource && <Switch aria-labelledby="ep-inherit" checked={draft.useServiceAuth} onCheckedChange={(useServiceAuth) => patch({ useServiceAuth })} />}
          <Button type="button" variant="outline" className="max-lg:h-10" onClick={onOpenAuth}>Configurar</Button>
        </div>
      )}
      <HookList phase="pre" steps={draft.preHooks} candidates={candidates} onChange={(preHooks) => patch({ preHooks })} />
      <HookList phase="post" steps={draft.postHooks} candidates={candidates} onChange={(postHooks) => patch({ postHooks })} />
    </div>
  );
}
