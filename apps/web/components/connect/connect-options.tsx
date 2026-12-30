'use client';

import { useEffect, useState } from 'react';
import { ConnectorLogoField } from '@/components/connector-logo';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Segment } from '@/components/ui/segment';
import { targetTemplate, type ConnectTarget } from './connect-model';
import type { ConnectState } from './use-connect';

const TRANSPORTS = [{ value: 'http', label: 'HTTP' }, { value: 'sse', label: 'SSE (legado)' }] as const;

/** Ajustes que já vêm prontos e poucos mudam. Abre sozinho quando o erro está em um deles. */
export function ConnectOptions({ target, connect }: { target: ConnectTarget; connect: ConnectState }) {
  const { values, edit, errors } = connect;
  const byUrl = target.kind === 'url';
  const hasError = Boolean(errors.slug || errors.logoUrl || (!byUrl && errors.name));
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (hasError) setOpen(true);
  }, [hasError]);

  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className="mt-4 text-[13px]">
      <summary className="w-fit rounded-sm py-1 font-[475] text-[var(--title)] max-lg:py-2.5">
        {byUrl ? 'Identificador, transporte e logo' : 'Nome, identificador e logo'} <span className="font-normal text-[var(--muted)]">(opcional)</span>
      </summary>
      <div className="mt-3 grid gap-4">
        {!byUrl && (
          <FormField id="connect-name" label="Nome" error={errors.name}>
            <Input className="h-10" autoComplete="off" value={values.name} onChange={(event) => edit({ name: event.target.value })} />
          </FormField>
        )}
        <FormField id="connect-slug" label="Identificador" error={errors.slug} hint="Os agentes chamam o conector por este nome.">
          <Input className="code-block h-10" autoComplete="off" spellCheck={false} placeholder="sai do nome" value={values.slug} onChange={(event) => edit({ slug: event.target.value.toLowerCase() })} />
        </FormField>
        {byUrl && (
          <div className="grid justify-items-start gap-2">
            <span className="font-medium text-[var(--muted)]">Transporte</span>
            <Segment label="Transporte" className="bg-[var(--background)]" options={TRANSPORTS} value={values.transport} onChange={(transport) => edit({ transport })} />
          </div>
        )}
        <ConnectorLogoField value={values.logoUrl} defaultLogoUrl={targetTemplate(target)?.logoUrl} name={values.name || 'conector'} transport={targetTemplate(target)?.transport ?? values.transport} onChange={(logoUrl) => edit({ logoUrl })} error={errors.logoUrl} />
      </div>
    </details>
  );
}
