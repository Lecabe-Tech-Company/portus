'use client';

import { Check, Circle, Loader2 } from 'lucide-react';
import { ErrorState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Segment } from '@/components/ui/segment';
import { cn } from '@/lib/utils';
import type { SkillImport } from './use-skill-import';

const STEPS = [
  { status: 'queued', label: 'Entrando na fila' },
  { status: 'running', label: 'Baixando e conferindo os arquivos' },
  { status: 'ready', label: 'Abrindo a revisão para você escolher' },
] as const;

export function ImportDialog({ open, onOpenChange, data }: { open: boolean; onOpenChange: (open: boolean) => void; data: SkillImport }) {
  const plugin = data.type === 'plugin';
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <form className="flex min-h-0 flex-col" onSubmit={(event) => { event.preventDefault(); void data.submit(); }}>
          <DialogHeader>
            <DialogTitle>Importar Skill</DialogTitle>
            <DialogDescription>Cole o link de um repositório ou o comando de instalação que você já usa. Nada é publicado antes de você escolher.</DialogDescription>
          </DialogHeader>
          <DialogBody className="grid gap-4">
            <Segment label="Tipo de pacote" className="justify-self-start" value={data.type} onChange={data.setType} disabled={data.running} options={[{ value: 'skills', label: 'Skills' }, { value: 'plugin', label: 'Plugins completos' }]} />
            <FormField id="skill-source" label="Repositório ou comando de instalação" required
              hint={plugin ? 'Endereço público do repositório, ou da pasta do plugin, no GitHub.' : 'Um repositório, uma pasta dele ou o comando npx skills add.'}>
              <Input autoFocus value={data.source} onChange={(event) => data.setSource(event.target.value)} disabled={data.running} required maxLength={2048} autoComplete="off" spellCheck={false}
                className="h-10 font-mono" placeholder={plugin ? 'https://github.com/dono/plugin' : 'npx skills add dono/repositorio'} />
            </FormField>
            {data.status && <ImportSteps status={data.status} />}
            {data.error && <ErrorState message={data.error} onRetry={data.retryStatus} />}
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" size="lg" onClick={() => onOpenChange(false)}>{data.running ? 'Continuar em segundo plano' : 'Cancelar'}</Button>
            <Button type="submit" size="lg" loading={data.running} disabled={!data.source.trim()}>{data.retrying ? 'Tentar novamente' : plugin ? 'Importar plugins' : 'Importar pacote'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ImportSteps({ status }: { status: string }) {
  const current = STEPS.findIndex((step) => step.status === status);
  return (
    <ol aria-live="polite" className="grid gap-2 text-[13px]">
      {STEPS.map((step, i) => {
        const Icon = i < current ? Check : i === current ? Loader2 : Circle;
        return (
          <li key={step.status} aria-current={i === current ? 'step' : undefined} className={cn('flex items-center gap-2', i > current ? 'text-[var(--muted)]' : 'text-[var(--title)]')}>
            <Icon className={cn('size-4 shrink-0', i < current && 'text-[var(--positive)]', i === current && 'motion-safe:animate-spin')} aria-hidden="true" />
            {step.label}
          </li>
        );
      })}
    </ol>
  );
}
