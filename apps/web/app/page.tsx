import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowRight, Check, Gauge, KeyRound, Layers, ShieldCheck } from 'lucide-react';
import { Logo } from '@/components/brand';
import { PlatformConnect } from '@/components/platform-connect';
import { Faq } from '@/components/landing/faq';
import { Hero } from '@/components/landing/hero';
import { LandingHeader } from '@/components/landing/landing-header';
import { ConnectionsMockup, InstallationMockup, OAuthMockup, ObservabilityMockup, Protections } from '@/components/landing/mockups';
import { AgentTerminal } from '@/components/landing/terminal';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const wrap = 'mx-auto w-full max-w-[1200px] px-4 sm:px-8';

function Section({ id, title, sub, bullets, children, reverse }: {
  id?: string;
  title: string;
  sub: string;
  bullets?: string[];
  children: ReactNode;
  /** Exemplo à esquerda, para as seções alternarem. */
  reverse?: boolean;
}) {
  return (
    <section id={id} className={cn(wrap, 'grid scroll-mt-20 items-center gap-8 py-12 sm:py-16 lg:grid-cols-2 lg:gap-16')}>
      <div className={cn(reverse && 'lg:order-2')}>
        <h2 className="section-title text-balance">{title}</h2>
        <p className="mt-4 max-w-lg text-[16px] leading-7">{sub}</p>
        {bullets && (
          <ul className="mt-6 grid gap-3">
            {bullets.map((bullet) => (
              <li key={bullet} className="flex gap-3 text-[15px] leading-6">
                <Check className="mt-1 size-4 shrink-0 text-[var(--accent-strong)]" aria-hidden="true" /> {bullet}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

const FEATURES = [
  { icon: Layers, title: 'Descoberta progressiva', text: 'O agente encontra a ferramenta quando precisa.' },
  { icon: KeyRound, title: 'Escopo por conexão', text: 'Cada token libera só o que você escolher.' },
  { icon: ShieldCheck, title: 'Sandbox e cifragem', text: 'nsjail, AES-256-GCM e versões fixadas.' },
  { icon: Gauge, title: 'Observabilidade', text: 'Chamadas, erros e latência por MCP.' },
];

function Features() {
  return (
    <section aria-label="Recursos" className={cn(wrap, 'grid items-center gap-8 py-12 sm:py-16 lg:grid-cols-[2fr_3fr] lg:gap-16')}>
      <ul className="divide-y divide-[var(--border-field)]">
        {FEATURES.map(({ icon: Icon, title, text }) => (
          <li key={title} className="flex gap-4 py-4">
            <Icon className="mt-0.5 size-5 shrink-0 text-[var(--accent-strong)]" strokeWidth={1.75} aria-hidden="true" />
            <div>
              <h2 className="text-[16px] leading-6 text-[var(--title)]">{title}</h2>
              <p className="text-[14px] leading-5">{text}</p>
            </div>
          </li>
        ))}
      </ul>
      <AgentTerminal />
    </section>
  );
}

function Closing() {
  return (
    <section className="mx-auto max-w-[1440px] px-2 pb-4 sm:px-4">
      <div className="flex flex-wrap items-end justify-between gap-8 rounded-3xl bg-[var(--copper)] px-4 py-10 text-[var(--graphite)] sm:px-8 sm:py-14 lg:px-12">
        <div className="max-w-2xl">
          <h2 className="text-balance text-[clamp(1.75rem,3.6vw,3rem)] leading-[1.1]">Qual ferramenta seu agente precisa acessar primeiro?</h2>
          <p className="mt-4 text-[16px] leading-6">Crie a conta, instale o primeiro MCP e conecte seu agente.</p>
        </div>
        <Link href="/register" className="inline-flex h-12 items-center gap-2 rounded-[var(--radius-control)] bg-[var(--graphite)] px-6 text-[14px] font-semibold text-[#F4F1EC] hover:bg-[#3A3733]">
          Criar minha conta <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-8 gap-y-2 px-4 py-6 text-[13px] text-[var(--muted)] sm:px-8 [&_a:hover]:text-[var(--title)]">
      <Logo />
      <nav aria-label="Informações legais" className="flex flex-wrap gap-x-6 [&>a]:inline-flex [&>a]:min-h-10 [&>a]:items-center">
        <Link href="/privacy">Política de Privacidade</Link>
        <Link href="/terms">Termos de Serviço</Link>
        <Link href="/login">Entrar</Link>
        <Link href="/register">Criar conta</Link>
      </nav>
      <p>© {new Date().getFullYear()} Lecabe. Plugway · Conectores MCP e APIs REST.</p>
    </footer>
  );
}

export default function Landing() {
  return (
    <div className="bg-[var(--background)]">
      <LandingHeader />
      <main>
        <Hero />
        <Features />
        <Section id="mcps" title="Monte o catálogo que seus agentes podem usar."
          sub="Instale um conector do catálogo, conecte um servidor MCP por URL ou cadastre endpoints da sua API REST."
          bullets={['Pacotes npm e PyPI com versão fixada e revisão', 'MCPs remotos via HTTP ou SSE', 'Campos obrigatórios e segredos claramente marcados', 'Status ao vivo: saudável, com erro ou aguardando autorização']}>
          <InstallationMockup />
        </Section>
        <Section id="credenciais" reverse title="Cada agente vê só o que precisa."
          sub="Crie tokens de acesso, cada um com o seu conjunto de MCPs. Ou conecte pelo OAuth e escolha os MCPs na tela de consentimento."
          bullets={['Tokens plw_ exibidos uma única vez', 'OAuth 2.1 com PKCE para Claude e outros clientes', 'Revogue ou mude o escopo a qualquer momento']}>
          <ConnectionsMockup />
        </Section>
        <Section title="Autorize MCPs com OAuth sem expor nada."
          sub="Linear, Notion, Sentry e outros MCPs remotos pedem OAuth. O Plugway faz o fluxo inteiro por você e guarda os tokens cifrados."
          bullets={['Registro dinâmico (DCR) ou o client do seu próprio app OAuth', 'Autorização vinculada à conta e à instalação', 'Renovação automática e botão de desconectar']}>
          <OAuthMockup />
        </Section>
        <Section id="observabilidade" reverse title="Saiba o que seus agentes fazem."
          sub="Compare o volume de chamadas, encontre as ferramentas com mais erros e abra os detalhes de uma execução. O histórico guarda metadados por 30 dias."
          bullets={['Taxa de erro, p50 e p95 por período', 'Ranking de tools e MCPs mais usados', 'Histórico e mensagens de erro por 30 dias']}>
          <ObservabilityMockup />
        </Section>
        <Section title="Isolado por padrão." sub="Rodar código de terceiros exige cuidado. Cada camada do Plugway parte do princípio de que um MCP pode se comportar mal.">
          <Protections />
        </Section>
        <section id="clientes" className="scroll-mt-20 bg-[var(--surface-muted)] py-12 sm:py-16">
          <div className={cn(wrap, 'grid gap-8 lg:grid-cols-[2fr_3fr] lg:gap-16')}>
            <div>
              <h2 className="section-title text-balance">Conecte o cliente que você já usa.</h2>
              <p className="mt-4 text-[16px] leading-7">Copie a configuração do seu cliente. Com OAuth, nem precisa de token: o cliente abre o Plugway e você escolhe os MCPs.</p>
            </div>
            <div className="min-w-0"><PlatformConnect /></div>
          </div>
        </section>
        <section id="faq" className={cn(wrap, 'grid scroll-mt-20 gap-8 py-12 sm:py-16 lg:grid-cols-[2fr_3fr] lg:gap-16')}>
          <h2 className="section-title text-balance">Perguntas frequentes.</h2>
          <Faq />
        </section>
        <Closing />
      </main>
      <Footer />
    </div>
  );
}
