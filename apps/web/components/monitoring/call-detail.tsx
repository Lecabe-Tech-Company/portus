'use client';

import Link from 'next/link';
import { TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CodeCopyField } from '@/components/ui/code-copy-field';
import { Offcanvas, OffcanvasBody, OffcanvasContent, OffcanvasDescription, OffcanvasHeader, OffcanvasTitle } from '@/components/ui/offcanvas';
import { formatDate } from '@/lib/hooks';
import type { CallLog } from '@/lib/types';
import { CallResult, diagnose } from './call-result';
import { connectorName, formatBytes, formatDuration, formatTokens, type ConnectorIndex } from './format';

export function CallDetail({ call, connectors, onClose }: { call: CallLog | undefined; connectors: ConnectorIndex; onClose: () => void }) {
  return (
    <Offcanvas open={Boolean(call)} onOpenChange={(open) => !open && onClose()}>
      {call && (
        <OffcanvasContent>
          <Detail call={call} connectors={connectors} />
        </OffcanvasContent>
      )}
    </Offcanvas>
  );
}

function Detail({ call, connectors }: { call: CallLog; connectors: ConnectorIndex }) {
  const diagnosis = diagnose(call, connectors.get(call.mcp)?.status);
  const facts = [
    ['Quando', formatDate(call.createdAt)],
    ['Conexão', call.grantName ?? 'Sem conexão'],
    ['Operação', call.discovery ? 'Descoberta de ferramentas' : 'Execução'],
    ['Duração', formatDuration(call.durationMs)],
    ['Enviado', formatBytes(call.requestBytes)],
    ['Recebido', formatBytes(call.responseBytes)],
    ['Tokens de entrada', formatTokens(call.inputTokens, call.requestBytes)],
    ['Tokens de saída', formatTokens(call.outputTokens, call.responseBytes)],
  ];
  return (
    <>
      <OffcanvasHeader>
        <OffcanvasTitle className="text-[20px] leading-7 [overflow-wrap:anywhere]">{call.tool}</OffcanvasTitle>
        <OffcanvasDescription className="text-[13px]">{connectorName(call.mcp, connectors)}</OffcanvasDescription>
      </OffcanvasHeader>
      <OffcanvasBody className="grid content-start gap-6 text-[13px]">
        <div className="grid gap-3">
          <CallResult status={call.status} />
          {diagnosis && (
            <div className="grid justify-items-start gap-3 rounded-[var(--radius-card)] bg-[var(--danger-soft)] p-4 text-[var(--title)]">
              <p className="flex gap-2"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--danger)]" aria-hidden="true" />{diagnosis.reason}</p>
              {diagnosis.fix && <Button variant="outline" asChild><Link href={diagnosis.fix.href}>{diagnosis.fix.label}</Link></Button>}
            </div>
          )}
        </div>
        {call.error && (
          <section aria-labelledby="call-error">
            <h3 id="call-error" className="font-semibold text-[var(--title)]">Resposta do conector</h3>
            <p className="mt-2 whitespace-pre-wrap font-mono text-[12.5px] leading-5 text-[var(--danger)] [overflow-wrap:anywhere]">{call.error}</p>
          </section>
        )}
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-2">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-[var(--muted)]">{label}</dt>
              <dd className="text-right tabular-nums text-[var(--title)] [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
        <section aria-labelledby="call-support" className="grid justify-items-start gap-2">
          <h3 id="call-support" className="font-semibold text-[var(--title)]">Código para suporte</h3>
          <CodeCopyField value={call.id} truncate={false} ariaLabel="Copiar código da chamada" />
        </section>
        <p className="text-[var(--muted)]">O Plugway mede o tamanho, mas não guarda o conteúdo {call.error ? 'enviado nem o recebido, só a mensagem de erro' : 'enviado nem o recebido'}.</p>
      </OffcanvasBody>
    </>
  );
}
