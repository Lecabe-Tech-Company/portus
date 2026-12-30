import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { AgentNetwork } from '@/components/auth/agent-network';
import { Button } from '@/components/ui/button';

export function Hero() {
  return (
    <section className="mx-auto max-w-[1440px] px-2 pt-2 sm:px-4">
      <div className="grid items-center gap-10 overflow-hidden rounded-3xl bg-[var(--graphite)] px-4 py-10 text-[#F4F1EC] sm:px-8 sm:py-14 lg:min-h-[min(640px,calc(100dvh-88px))] lg:grid-cols-2 lg:gap-12 lg:px-12 [[data-theme=dark]_&]:bg-[var(--tile)]">
        <div>
          <h1 className="text-balance text-[clamp(1.75rem,4.6vw,4rem)] leading-[1.08]">Conecte seus agentes a ferramentas, APIs e skills.</h1>
          <p className="mt-6 max-w-lg text-[16px] leading-7 text-white/80">
            Use um único endereço MCP. Escolha quais conectores, endpoints e skills cada conexão libera e acompanhe as chamadas pelo painel.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button size="lg" asChild className="h-12"><Link href="/register">Criar meu hub <ArrowRight aria-hidden="true" /></Link></Button>
            <a href="#clientes" className="inline-flex h-12 items-center rounded-[var(--radius-control)] border border-white/30 px-6 text-[14px] font-[475] hover:bg-white/10">Ver como conectar</a>
          </div>
        </div>
        <AgentNetwork className="h-[320px] w-full lg:h-[400px]" />
      </div>
    </section>
  );
}
