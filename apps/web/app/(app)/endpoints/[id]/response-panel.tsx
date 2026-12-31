'use client';

import { useState } from 'react';
import { Play } from 'lucide-react';
import { CopyButton } from '@/components/copy-button';
import { ErrorState } from '@/components/empty-state';
import { StatusBadge } from '@/components/ui/badge';
import { CodeCopyField } from '@/components/ui/code-copy-field';
import { Segment } from '@/components/ui/segment';
import { Pending } from '@/components/ui/skeleton';
import type { RestEndpointDetail, RestEndpointTestResult } from '@/lib/types';
import { cn } from '@/lib/utils';

const asText = (body: unknown) => (body === null || body === undefined || body === '' ? '' : typeof body === 'string' ? body : JSON.stringify(body, null, 2));

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  return bytes < 1024 ** 2 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 ** 2).toFixed(2)} MB`;
}

/** Por que o agente recebeu menos do que a API respondeu. */
function hiddenReason(result: RestEndpointTestResult, policy: RestEndpointDetail['responsePolicy']) {
  if (result.truncated) return 'A resposta passa de 2 MB, o máximo deste teste. Ao agente, áudio, imagem e outros arquivos chegam por link, até 25 MB.';
  if (!result.ok) return 'O corpo não chega ao agente quando a API responde com erro.';
  if (policy !== 'redacted_body') return 'O corpo não chega ao agente. Para liberar, desligue Sanitizar a resposta.';
  return 'O corpo não chega ao agente: a resposta contém uma credencial.';
}

type View = 'api' | 'agent';

function Result({ result, policy }: { result: RestEndpointTestResult; policy: RestEndpointDetail['responsePolicy'] }) {
  const [view, setView] = useState<View>('api');
  const text = asText(view === 'api' && result.raw ? result.raw.body : result.body);
  const steps = result.trace && result.trace.length > 1 ? result.trace : [];
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {steps.length > 0 && (
        <ol aria-label="Etapas" className="flex flex-wrap gap-x-4 gap-y-1">
          {steps.map((step, index) => (
            <li key={index}><StatusBadge tone={step.status === 'error' ? 'destructive' : step.status === 'ok' ? 'positive' : 'neutral'} className="whitespace-normal"
              label={[step.label, step.httpStatus, step.durationMs ? `${step.durationMs} ms` : ''].filter(Boolean).join(', ')} /></li>
          ))}
        </ol>
      )}
      {result.outcomeUnknown && <p className="text-[13px] text-[var(--warning)]">O tempo acabou depois do envio. A API pode ter feito o que foi pedido.</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segment label="Ver a resposta" value={view} onChange={setView} options={[{ value: 'api', label: 'O que a API respondeu' }, { value: 'agent', label: 'O que o agente recebe' }]} />
        {text && <CopyButton value={text} label="Copiar" className="max-lg:h-10" />}
      </div>
      {view === 'agent' && result.redacted && <p className="text-[13px] leading-5 text-[var(--warning)]">{hiddenReason(result, policy)}</p>}
      <pre className="code-block min-h-32 flex-1 overflow-auto whitespace-pre-wrap rounded-[var(--radius-control)] bg-[var(--background)] p-3 text-[12px] text-[var(--title)] [overflow-wrap:anywhere] [scrollbar-width:thin]">{text || 'Sem corpo.'}</pre>
      {view === 'api' && result.raw && <p className="text-[12px] text-[var(--muted)]">{formatBytes(result.raw.bytes)}{result.raw.truncated ? ', mostrando só o começo' : ''}. Credenciais aparecem mascaradas.</p>}
    </div>
  );
}

/** Lado direito do teste: espera, erro ou a resposta como a API mandou e como o agente recebe. */
export function ResponsePanel({ testing, error, result, needsValues, policy, className }: {
  testing: boolean;
  error: string | null;
  result: RestEndpointTestResult | null;
  needsValues: boolean;
  policy: RestEndpointDetail['responsePolicy'];
  className?: string;
}) {
  return (
    <section aria-label="Resposta" aria-live="polite" className={cn('min-h-0 min-w-0 flex-col gap-4 overflow-y-auto rounded-[var(--radius-tile)] bg-[var(--tile)] p-6 max-sm:p-4', className)}>
      <div className="flex min-h-8 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
        <h2 className="text-[16px] leading-6 text-[var(--title)]">Resposta</h2>
        {result && !testing && (
          <>
            <StatusBadge tone={result.ok ? 'positive' : 'destructive'} label={String(result.status)} />
            <span className="tabular text-[var(--muted)]">{result.durationMs.toLocaleString('pt-BR')} ms</span>
            {result.contentType && <span className="font-mono text-[12px] text-[var(--muted)] [overflow-wrap:anywhere]">{result.contentType}</span>}
            {result.traceId && <CodeCopyField value={result.traceId} ariaLabel="Copiar código da chamada" className="max-w-40 lg:ml-auto" />}
          </>
        )}
      </div>
      {testing ? <Pending label="Chamando a API" /> : error ? <ErrorState message={error} /> : result ? <Result key={result.traceId} result={result} policy={policy} /> : (
        <div className="grid flex-1 place-content-center justify-items-center gap-3 py-8 text-center text-[13px] text-[var(--muted)]">
          <Play className="size-6" aria-hidden="true" />
          <p className="max-w-[32ch]">{needsValues ? 'Preencha os valores obrigatórios e execute para ver a resposta.' : 'Execute para ver a resposta.'}</p>
        </div>
      )}
    </section>
  );
}
