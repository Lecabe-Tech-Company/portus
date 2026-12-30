import Link from 'next/link';
import { ArrowRight, PlugZap } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Sem o conector nativo ligado, os endpoints existem mas nenhum agente os alcança. */
export function ConnectorNotice({ href }: { href: string }) {
  return (
    <div className="mb-4 flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-[var(--radius-card)] bg-[var(--tile)] px-4 py-3 text-[13px]">
      <PlugZap className="size-4 shrink-0 text-[var(--title)]" aria-hidden="true" />
      <p className="min-w-0 flex-1 basis-56 text-[var(--text)]">Os agentes ainda não chamam suas APIs. Ative o conector <strong className="text-[var(--title)]">Plugway REST</strong> para liberar os endpoints ativos.</p>
      <Button variant="outline" asChild className="max-lg:h-10"><Link href={href}>Ativar conector <ArrowRight aria-hidden="true" /></Link></Button>
    </div>
  );
}
