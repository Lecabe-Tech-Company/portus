import Link from 'next/link';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { AgentNetwork } from '@/components/auth/agent-network';
import { Logo } from '@/components/brand';
import { Button } from '@/components/ui/button';

const SECTIONS = [
  ['mcps', 'Conectores'],
  ['credenciais', 'Conexões'],
  ['observabilidade', 'Observabilidade'],
  ['clientes', 'Clientes'],
  ['faq', 'FAQ'],
];

export function LandingHeader() {
  return (
    <header className="sticky top-0 z-20 bg-[var(--background)]">
      <div className="mx-auto flex min-h-16 max-w-[1440px] flex-wrap items-center justify-between gap-x-2 px-4 sm:px-8">
        <Logo />
        <nav aria-label="Seções" className="hidden items-center text-[14px] font-[475] lg:flex">
          {SECTIONS.map(([id, label]) => <a key={id} href={`#${id}`} className="inline-flex h-10 items-center rounded-[var(--radius-control)] px-3 hover:bg-[var(--surface-hover)] hover:text-[var(--title)]">{label}</a>)}
        </nav>
        <div className="flex items-center gap-1 sm:gap-2">
          <Button variant="ghost" size="lg" asChild className="px-3"><Link href="/login">Entrar</Link></Button>
          <Button size="lg" asChild className="px-3 max-[359px]:hidden sm:px-6"><Link href="/register">Começar</Link></Button>
        </div>
      </div>
      <details className="group border-y border-[var(--border)] px-4 text-[14px] sm:px-8 lg:hidden">
        <summary className="flex min-h-11 list-none items-center justify-between font-[475] text-[var(--title)] [&::-webkit-details-marker]:hidden">
          Explorar o Plugway <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <nav aria-label="Seções da página" className="grid grid-cols-2 pb-2">
          {SECTIONS.map(([id, label]) => <a key={id} href={`#${id}`} className="flex min-h-10 items-center">{label}</a>)}
        </nav>
      </details>
    </header>
  );
}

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
