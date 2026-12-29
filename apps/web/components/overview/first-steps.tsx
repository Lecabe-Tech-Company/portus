'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { motion } from 'motion/react';
import { ConnectorLogo } from '@/components/connector-logo';
import type { AvailableConnector, InstalledConnector } from '@/components/connectors/use-connectors';
import { CopyLine } from '@/components/copy-line';
import { PlatformConnect } from '@/components/platform-connect';
import { Button } from '@/components/ui/button';
import type { Grant } from '@/lib/types';
import { cn } from '@/lib/utils';

const SUGGESTED = 4;
const FIRST_REQUEST = 'Liste as ferramentas que você tem no Plugway e diga o que dá para fazer com cada uma.';

const isActive = (grant: Grant) => !grant.revokedAt;

/** Passos que faltam até a primeira chamada. `null` quando a conta já está em uso. */
export function currentStep(installed: number, grants: Grant[]) {
  if (grants.some((grant) => grant.lastUsedAt)) return null;
  if (!installed) return 0;
  return grants.some(isActive) ? 2 : 1;
}

/** Conta nova: em vez de números vazios, o próximo passo pronto para fazer ali mesmo. */
export function FirstSteps({ step, installed, available }: { step: number; installed: InstalledConnector[]; available: AvailableConnector[] }) {
  const steps: { title: string; done: string; content: ReactNode }[] = [
    { title: 'Conecte um sistema', done: `${installed[0]?.name ?? 'Um conector'} conectado`, content: <Suggestions items={available} /> },
    {
      title: 'Ligue o seu agente',
      done: 'Agente ligado',
      content: (
        <>
          <p className="mb-3">Escolha onde você usa inteligência artificial. Ele entra com a sua conta pelo navegador.</p>
          <PlatformConnect popover />
        </>
      ),
    },
    {
      title: 'Faça a primeira chamada',
      done: '',
      content: (
        <>
          <p className="mb-3">Mande este pedido ao seu agente. Quando ele responder, os números aparecem aqui sozinhos.</p>
          <CopyLine value={FIRST_REQUEST} label="Copiar o pedido" primary />
        </>
      ),
    },
  ];
  return (
    <section className="mx-auto flex w-full max-w-[640px] flex-1 flex-col justify-center gap-6 py-6 lg:pb-[10vh]">
      <div>
        <h2 className="text-balance text-[32px] leading-10 text-[var(--title)] max-sm:text-[24px] max-sm:leading-8">{step ? 'Continue de onde parou' : 'Três passos até a primeira chamada'}</h2>
        <p className="mt-2 text-[16px] leading-6">Depois disso, seus agentes usam os seus sistemas por um endereço só.</p>
      </div>
      <ol>
        {steps.map(({ title, done, content }, i) => {
          const state = i < step ? 'done' : i === step ? 'now' : 'later';
          return (
            <motion.li key={title} aria-current={state === 'now' ? 'step' : undefined} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24, delay: i * 0.05 }}
              className="grid grid-cols-[32px_minmax(0,1fr)] gap-x-4 border-t border-[var(--border)] py-4">
              <span className={cn('grid size-8 place-items-center rounded-[var(--radius-control)] text-[13px] font-semibold', state === 'done' ? 'bg-[var(--supporting)] text-[var(--on-supporting)]' : state === 'now' ? 'bg-[var(--accent)] text-[var(--on-accent)]' : 'bg-[var(--surface-muted)] text-[var(--muted)]')}>
                {state === 'done' ? <Check className="size-4" role="img" aria-label="Feito" /> : i + 1}
              </span>
              <div className="min-w-0 self-center">
                <h3 className={cn('text-[14px] font-semibold leading-6', state === 'later' ? 'text-[var(--muted)]' : 'text-[var(--title)]')}>{state === 'done' ? done : title}</h3>
                {state === 'now' && <div className="mt-2 text-[14px] leading-5">{content}</div>}
              </div>
            </motion.li>
          );
        })}
      </ol>
      <p className="text-[14px]">Prefere ler antes? <Link href="/guides/primeira-chamada" className="font-[475] text-[var(--accent-strong)] underline-offset-4 hover:underline">Veja o passo a passo</Link></p>
    </section>
  );
}

function Suggestions({ items }: { items: AvailableConnector[] }) {
  return (
    <>
      <p className="mb-3">Comece por um que você já usa. Os outros você conecta depois.</p>
      <ul className="mb-3 grid gap-2 sm:grid-cols-2">
        {items.slice(0, SUGGESTED).map(({ template, name, category }) => (
          <li key={template.id} className="min-w-0">
            <Link href={`/installations/new?template=${template.id}`} className="flex h-full items-center gap-3 rounded-[var(--radius-card)] bg-[var(--tile)] p-3 hover:bg-[var(--surface-hover)]">
              <ConnectorLogo logoUrl={template.logoUrl} name={name} transport={template.transport} className="size-10" />
              <span className="min-w-0"><strong className="block truncate font-semibold text-[var(--title)]">{name}</strong><span className="block truncate text-[13px] text-[var(--muted)]">{category}</span></span>
            </Link>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2"><Button asChild><Link href="/installations?tab=all">Ver todo o catálogo</Link></Button><Button variant="ghost" asChild><Link href="/installations/remote">Conectar pelo endereço</Link></Button></div>
    </>
  );
}
