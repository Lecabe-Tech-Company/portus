import Link from 'next/link';
import { Plus, SlidersHorizontal } from 'lucide-react';
import { motion } from 'motion/react';
import { StatusBadge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { Awning } from './awning';
import { FacadeNumber } from './facade-number';
import { authState, shortUrl, type ApiInstance } from './model';
import styles from './street.module.css';
import type { UsageMap } from './use-rest-apis';

/** Fachada de uma instância. O corpo é a porta: abre endereço, credenciais e remoção. */
export function StreetFacade({ instance, usage, crowded, onOpen }: { instance: ApiInstance; usage: UsageMap; crowded: boolean; onOpen: () => void }) {
  const { service, label, color } = instance;
  const state = authState(service);
  const content = (
    <>
      <strong className={cn('w-full [overflow-wrap:anywhere]', crowded ? 'min-h-15 text-[13px] font-semibold leading-5' : 'display text-[20px] leading-7')}>{label}</strong>
      {service?.baseUrl && <span className="block w-full truncate font-mono text-[12px] leading-5 text-[var(--muted)]" title={service.baseUrl}>{shortUrl(service.baseUrl)}</span>}
      <FacadeNumber instance={instance} usage={usage} className={crowded ? 'mt-2 text-[24px] leading-8' : 'mt-4 text-[40px] leading-12'} />
      {service && (
        <span className="mt-auto flex w-full items-center justify-between gap-2 pt-2">
          {state && <StatusBadge tone={state.tone} label={state.label} className={crowded ? 'text-[12px]' : undefined} />}
          {!crowded && <SlidersHorizontal className="size-4 shrink-0 max-[380px]:hidden" aria-hidden="true" />}
        </span>
      )}
    </>
  );
  return (
    <div role="columnheader" className={styles.facade}>
      <motion.span className="relative z-1 block" initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }} style={{ transformOrigin: 'top' }}>
        <Awning color={color} />
      </motion.span>
      {service
        ? <button type="button" onClick={onOpen} aria-label={`Abrir ${label}: endereço, credenciais e remoção`} className={styles.door}>{content}</button>
        : <div className={styles.door}>{content}</div>}
    </div>
  );
}

/** Lote vago ao lado das fachadas: o próximo passo desta API. */
export function StreetLot({ href, label }: { href: string; label: string }) {
  return <Link href={href} className={styles.lot}><Plus className="size-6" aria-hidden="true" />{label}</Link>;
}
