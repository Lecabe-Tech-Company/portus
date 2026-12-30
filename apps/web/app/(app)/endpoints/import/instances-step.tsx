'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ArrowRight, KeyRound, Plus } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { ApiMark, Awning, awningColor } from '@/components/rest-apis/awning';
import { instanceLabel, shortUrl } from '@/components/rest-apis/model';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { RestServiceSummary } from '@/lib/types';
import { InstanceForm, type ImportedApi } from './instance-form';
import { StepFrame } from './step-frame';

export interface CreatedInstance {
  service: RestServiceSummary;
  /** Falha ao guardar os cabeçalhos: a instância existe, mas falta completar. */
  warning?: string;
}

/** Etapa 3: uma fachada por conta ou loja, com endereço e credenciais próprios. */
export function InstancesStep({ source, existing, created, onCreated, onContinue, onReimport }: {
  source: ImportedApi;
  existing: number;
  created: CreatedInstance[];
  onCreated: (instance: CreatedInstance) => void;
  onContinue: () => void;
  /** Só para modelos prontos: importar de novo com outra seleção de endpoints. */
  onReimport?: () => void;
}) {
  const [open, setOpen] = useState(true);
  const title = created.length ? 'Quer conectar outra?' : existing ? `Nova instância de ${source.name}` : 'Conecte a primeira instância';
  const lead = created.length ? 'Os endpoints são os mesmos. Só mudam o endereço e as credenciais.'
    : existing ? 'Usa os mesmos endpoints das outras, com endereço e credenciais próprios.' : 'Cada instância é uma conta ou loja, com o próprio endereço e as próprias credenciais.';
  const showForm = open || !created.length;
  return (
    <StepFrame title={title} lead={lead} mark={<ApiMark name={source.name} className="max-sm:hidden" />}
      footer={!showForm && (
        <>
          <Button size="lg" onClick={onContinue}>Continuar <ArrowRight aria-hidden="true" /></Button>
          <Button size="lg" variant="outline" onClick={() => setOpen(true)}><Plus aria-hidden="true" /> Outra instância</Button>
        </>
      )}>
      {created.length > 0 && (
        <ul className="mb-6 grid gap-x-6 gap-y-4 px-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          <AnimatePresence initial={false}>
            {created.map(({ service, warning }, index) => (
              <motion.li key={service.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex min-w-0 flex-col">
                <Awning color={awningColor(existing + index)} small />
                <div className="flex flex-1 flex-col items-start gap-1 rounded-b-[var(--radius-tile)] bg-[var(--tile)] px-4 pb-4 pt-6 text-[13px]">
                  <strong className="display text-[16px] leading-6 text-[var(--title)] [overflow-wrap:anywhere]">{instanceLabel(service.name, source.name)}</strong>
                  {service.baseUrl && <span className="w-full truncate font-mono text-[12px] text-[var(--muted)]">{shortUrl(service.baseUrl)}</span>}
                  {warning ? <StatusBadge tone="warning" label="Faltam os cabeçalhos" /> : source.needsLogin ? <StatusBadge tone="warning" label="Falta configurar o acesso" /> : <StatusBadge tone="positive" label="Criada" />}
                  {warning && <p className="text-[var(--text)] [overflow-wrap:anywhere]">{warning}</p>}
                  <Button variant="outline" asChild className="mt-2 max-lg:h-10"><Link href={`/endpoints/services/${service.id}/auth`}><KeyRound aria-hidden="true" /> Credenciais</Link></Button>
                </div>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
      {showForm && <InstanceForm key={created.length} source={source} onCancel={created.length ? () => setOpen(false) : undefined} onCreated={(service, warning) => { setOpen(false); onCreated({ service, warning }); }} />}
      {onReimport && !created.length && <Button variant="link" className="mt-4 whitespace-normal px-0 text-left max-lg:min-h-10" onClick={onReimport}>Importar este modelo de novo, com outros endpoints</Button>}
    </StepFrame>
  );
}
