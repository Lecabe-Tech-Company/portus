'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { ChevronRight, Plus } from 'lucide-react';
import { motion } from 'motion/react';
import { StatusBadge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { ApiMark, Awning } from './awning';
import { FacadeNumber } from './facade-number';
import { authState, buildRows, plural, shortUrl, SOURCE_LABEL, type ApiGroup, type ApiInstance } from './model';
import styles from './street.module.css';
import type { UsageMap } from './use-rest-apis';

/** Acima disso, o quarteirão mostra o total e a página da API mostra o resto. */
const MAX_SHOPS = 8;

function Shop({ instance, usage }: { instance: ApiInstance; usage: UsageMap }) {
  const state = authState(instance.service);
  return (
    <Link href={`/endpoints?api=${instance.id}`} className="group flex min-w-0 flex-col">
      <Awning color={instance.color} small />
      <span className={cn(styles.door, 'px-4! pb-3! pt-6! group-hover:bg-[var(--surface-hover)]')}>
        <strong className="display text-[15px] leading-5 [overflow-wrap:anywhere]">{instance.label}</strong>
        {instance.service?.baseUrl && <span className="block max-w-full truncate font-mono text-[11px] leading-4 text-[var(--muted)]">{shortUrl(instance.service.baseUrl)}</span>}
        <FacadeNumber instance={instance} usage={usage} className="mt-3 text-[28px] leading-8" />
        {state && <StatusBadge tone={state.tone} label={state.label} className="mt-auto pt-2" />}
      </span>
    </Link>
  );
}

/** Um quarteirão: a placa com o nome da API e uma fachada por instância. A largura acompanha o número de fachadas. */
export function ApiBlock({ group, usage }: { group: ApiGroup; usage: UsageMap }) {
  const shops = group.instances.slice(0, MAX_SHOPS);
  const hidden = group.instances.length - shops.length;
  const columns = Math.max(1, shops.length + (hidden ? 1 : 0));
  const endpoints = useMemo(() => buildRows(group).length, [group]);
  const drafts = group.instances.reduce((sum, instance) => sum + instance.endpoints.filter((endpoint) => !endpoint.enabled).length, 0);
  const facts = [
    group.instances.length ? `${plural(endpoints, 'endpoint', 'endpoints')}${group.instances.length > 1 ? ` em ${group.instances.length} instâncias` : ''}` : 'Sem instância ainda',
    drafts > 0 && plural(drafts, 'rascunho', 'rascunhos'),
  ].filter(Boolean).join(', ');

  return (
    <motion.section layout="position" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2, ease: 'easeOut' }}
      aria-label={group.name} className="flex min-w-0 flex-col border-b border-[var(--border-field)] pb-6"
      style={{ flex: `${columns} 1 min(100%, ${columns * 224}px)`, maxWidth: `max(${columns * 360}px, min(100%, 360px))` }}>
      <Link href={group.href} className="group mb-4 flex min-w-0 items-center gap-3 rounded-[var(--radius-control)]">
        <ApiMark name={group.name} />
        <span className="min-w-0">
          <span className="flex items-center gap-1">
            <h2 className="min-w-0 text-[20px] leading-6 text-[var(--title)] [overflow-wrap:anywhere]">{group.name}</h2>
            <ChevronRight className="size-4 shrink-0 text-[var(--muted)] transition-transform group-hover:translate-x-1" aria-hidden="true" />
          </span>
          <span className="block text-[13px] text-[var(--muted)]">{facts}{group.sourceFormat && SOURCE_LABEL[group.sourceFormat] ? `. ${SOURCE_LABEL[group.sourceFormat]}` : ''}</span>
        </span>
      </Link>
      <div className="grid flex-1 grid-cols-[repeat(auto-fit,minmax(min(100%,152px),1fr))] gap-x-4 gap-y-6 px-1">
        {shops.map((instance) => <Shop key={instance.id} instance={instance} usage={usage} />)}
        {hidden > 0 && <Link href={group.href} className={styles.lot}>Mais {hidden}</Link>}
        {!shops.length && (
          <Link href={`/endpoints/import?definition=${group.definitionId}`} className={cn(styles.lot, 'min-h-40')}>
            <Plus className="size-6" aria-hidden="true" /> Criar a primeira instância
          </Link>
        )}
      </div>
    </motion.section>
  );
}
