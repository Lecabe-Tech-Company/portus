'use client';

import { useEffect, useRef, useState } from 'react';
import { PlatformConnect } from '@/components/platform-connect';
import { DetailActions, DetailSection } from '@/components/detail-panel';
import { CopyLine } from '@/components/copy-line';
import { Button } from '@/components/ui/button';

/** O token aparece uma única vez: fechar sem copiar pede confirmação, na tela que o mostra. */
export function TokenReveal({ name, token, onCopied, onDone }: { name: string; token: string; onCopied: () => void; onDone: () => void }) {
  const title = useRef<HTMLHeadingElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => title.current?.focus(), []);
  return (
    <>
      <h2 ref={title} tabIndex={-1} className="text-[16px] leading-6 text-[var(--title)] outline-none [overflow-wrap:anywhere]">Token de {name}</h2>
      <p role="status" className="mb-4 mt-1 text-[13px] leading-5">Copie agora e guarde em lugar seguro. Ele não aparece de novo.</p>
      <CopyLine value={token} label="Copiar token" primary={!copied} onCopied={() => { setCopied(true); onCopied(); }} />
      <DetailSection title="Ligar um agente com este token">
        <PlatformConnect token={token} initial="cursor" className="mt-2" />
      </DetailSection>
      <DetailActions><Button type="button" variant="outline" onClick={onDone}>Pronto</Button></DetailActions>
    </>
  );
}
