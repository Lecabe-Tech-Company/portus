import Link from 'next/link';
import { Button } from '@/components/ui/button';

/** Monitoramento antes da primeira chamada: o desenho do gráfico que vai existir e o próximo passo. */
export function QuietScene({ title, text }: { title: string; text: string }) {
  return (
    <div className="relative grid min-h-[360px] flex-1 place-items-center">
      <svg viewBox="0 0 800 200" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-x-0 top-6 h-[calc(100%-72px)] w-full fill-none">
        <path d="M0 190H800M0 130H800M0 70H800M0 10H800" vectorEffect="non-scaling-stroke" className="stroke-[var(--border)]" />
        <path d="M0 150C80 150 90 90 170 96S290 160 370 120 480 40 560 60 690 130 800 40" vectorEffect="non-scaling-stroke" className="stroke-[var(--border-strong)] stroke-2 [stroke-dasharray:2_8] [stroke-linecap:round]" />
      </svg>
      <div className="relative grid max-w-md justify-items-center gap-2 rounded-[var(--radius-tile)] bg-[var(--background)] px-6 py-6 text-center sm:px-10">
        <h2 className="text-[24px] leading-8 text-[var(--title)]">{title}</h2>
        <p className="text-[14px] leading-5">{text}</p>
        <Button size="lg" className="mt-3" asChild><Link href="/dashboard">Conectar meu agente</Link></Button>
      </div>
    </div>
  );
}
