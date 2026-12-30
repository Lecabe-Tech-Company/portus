'use client';

import Link from 'next/link';
import { useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useStoredList } from '@/lib/use-stored-list';
import { cn } from '@/lib/utils';
import type { Alert } from './alerts';

const HIDDEN_KEY = 'plugway-hidden-alerts';
const TONE = { danger: 'text-[var(--danger)]', warning: 'text-[var(--warning)]' } as const;

/** Só o alerta mais grave aparece na página. Os outros abrem por cima, quando a pessoa quiser. */
export function AlertStrip({ alerts }: { alerts: Alert[] }) {
  const [hidden, saveHidden] = useStoredList(HIDDEN_KEY);
  const [open, setOpen] = useState(false);
  const shown = alerts.filter(({ id }) => !hidden.includes(id));
  const [first, ...others] = shown;
  const hiddenCount = alerts.length - shown.length;
  // Guarda só o que ainda existe, para a lista não crescer para sempre.
  const hide = (id: string) => saveHidden([...alerts.filter((alert) => hidden.includes(alert.id)).map((alert) => alert.id), id]);
  const restore = <Button variant="link" onClick={() => saveHidden([])}>Mostrar alertas ocultos</Button>;

  if (!first) return hiddenCount ? <p className="flex shrink-0 flex-wrap items-center gap-2 text-[13px] text-[var(--muted)]">Nenhum alerta aberto. {restore}</p> : null;
  return (
    <>
      <section aria-label="Alerta mais grave" className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--surface)] py-1 pl-4 pr-1 max-lg:p-4">
        <TriangleAlert className={cn('size-4 shrink-0 max-sm:hidden', TONE[first.tone])} aria-hidden="true" />
        <p className="min-w-0 flex-[1_1_240px] text-[13px] leading-5 text-[var(--muted)] [overflow-wrap:anywhere] lg:line-clamp-1" title={first.text}><strong className="font-semibold text-[var(--title)]">{first.title}.</strong> {first.text}</p>
        <div className="flex flex-wrap items-center gap-1">
          <Button asChild><Link href={first.action.href}>{first.action.label}</Link></Button>
          {others.length > 0 && <Button variant="ghost" className="text-[var(--accent-strong)]" onClick={() => setOpen(true)}>{others.length === 1 ? 'Ver mais 1 alerta' : `Ver mais ${others.length} alertas`}</Button>}
          {!others.length && <Button variant="ghost" onClick={() => hide(first.id)}>Ocultar</Button>}
        </div>
      </section>
      <Dialog open={open && others.length > 0} onOpenChange={setOpen}>
        <DialogContent size="lg" aria-describedby={undefined}>
          <DialogHeader><DialogTitle>Outros alertas</DialogTitle></DialogHeader>
          <DialogBody>
            <ul>
              <AnimatePresence initial={false}>
                {others.map((alert) => (
                  <motion.li key={alert.id} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden border-t border-[var(--border)] first:border-t-0">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 pr-1">
                      <Badge variant="neutral" className="w-20 justify-center text-[12px]">{alert.kind}</Badge>
                      <div className="min-w-0 flex-[1_1_280px]">
                        <h3 className="text-[14px] font-semibold leading-5 text-[var(--title)] [overflow-wrap:anywhere]">{alert.title}</h3>
                        <p className="text-[13px] leading-5 text-[var(--muted)] [overflow-wrap:anywhere]">{alert.text}</p>
                      </div>
                      <div className="flex gap-1">
                        <Button variant="outline" asChild><Link href={alert.action.href} aria-label={`${alert.action.label}: ${alert.title}`}>{alert.action.label}</Link></Button>
                        <Button variant="ghost" onClick={() => hide(alert.id)} aria-label={`Ocultar: ${alert.title}`}>Ocultar</Button>
                      </div>
                    </div>
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
            {hiddenCount > 0 && <div className="border-t border-[var(--border)] pt-3">{restore}</div>}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  );
}
