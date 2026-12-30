'use client';

import { AnimatePresence, motion } from 'motion/react';
import { ConnectorLogo } from '@/components/connector-logo';
import { StatusBadge, type StatusTone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/lib/hooks';
import type { Template } from '@/lib/types';
import { NO_CATEGORY } from './use-connectors';

const REVIEW: Record<Template['status'], { tone: StatusTone; label: string }> = {
  pending: { tone: 'warning', label: 'Em revisão' },
  approved: { tone: 'positive', label: 'Aprovado' },
  rejected: { tone: 'destructive', label: 'Recusado' },
};

/** O que a pessoa enviou para o catálogo e em que pé está a revisão. */
export function Publications({ items, onNewVersion }: { items: Template[]; onNewVersion: (template: Template) => void }) {
  return (
    <ul aria-label="Minhas publicações" className="border-b border-[var(--border)]">
      <AnimatePresence initial={false} mode="popLayout">
        {items.map((template) => (
          <motion.li key={template.id} layout="position" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-2 border-t border-[var(--border)] py-4 md:grid-cols-[auto_minmax(0,1fr)_auto_auto]">
            <ConnectorLogo logoUrl={template.logoUrl} name={template.name} transport={template.transport} className="size-10" />
            <div className="min-w-0">
              <h3 className="display text-[16px] leading-6 text-[var(--title)] [overflow-wrap:anywhere]">{template.name}</h3>
              <p className="text-[13px] leading-5 text-[var(--muted)] [overflow-wrap:anywhere]">{template.category || NO_CATEGORY}, enviado em {formatDate(template.createdAt, false)}. <span className="font-mono text-[12px]">{template.packageRef ?? template.url}</span></p>
              {template.reviewNote && <p className="mt-1 text-[13px] leading-5 text-[var(--text)] [overflow-wrap:anywhere]">Resposta da revisão: {template.reviewNote}</p>}
            </div>
            <StatusBadge {...REVIEW[template.status]} className="max-md:col-start-2" />
            <Button variant="outline" className="max-md:col-start-2 max-md:justify-self-start" onClick={() => onNewVersion(template)} aria-label={`Nova versão de ${template.name}`}>Nova versão</Button>
          </motion.li>
        ))}
      </AnimatePresence>
    </ul>
  );
}
