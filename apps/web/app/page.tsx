import Link from 'next/link';
import { ArrowRight, Boxes, Check, Gauge, KeyRound, Layers, ShieldCheck, Terminal } from 'lucide-react';
import { Logo } from '@/components/brand';
import { ClientSnippets } from '@/components/client-snippets';
import { AgentTerminal, CredentialsMockup, InstallationMockup, OAuthMockup, ObservabilityMockup, SandboxMockup } from '@/components/landing/mockups';

const cta =
  'inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-[10px] px-5 text-[14px] font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]';

function Section({
  id,
  eyebrow,
  title,
  sub,
  bullets,
  children,
  reverse,
}: {
  id?: string;
  eyebrow: string;
  title: string;
  sub: string;
  bullets?: string[];
  children: React.ReactNode;
  reverse?: boolean;
}) {
  return (
    <section id={id} className="border-t border-[var(--border)] py-20 sm:py-24">
      <div className={`mx-auto grid max-w-6xl grid-cols-1 items-center gap-12 px-4 sm:px-6 lg:grid-cols-2 lg:gap-16 ${reverse ? 'lg:[&>div:first-child]:order-2' : ''}`}>
        <div>
          <p className="eyebrow text-[var(--accent)]">{eyebrow}</p>
          <h2 className="section-title mt-3">{title}</h2>
          <p className="mt-4 max-w-lg text-[16px] leading-7 text-[var(--muted)]">{sub}</p>
          {bullets && (
            <ul className="mt-6 grid gap-2.5">
              {bullets.map((b) => (
                <li key={b} className="flex gap-2.5 text-[14.5px] text-[var(--text)]">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                  {b}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="min-w-0">{children}</div>
      </div>
    </section>
  );
}

const sections = [['mcps', 'Conectores'], ['credenciais', 'Credenciais'], ['observabilidade', 'Observabilidade'], ['clientes', 'Clientes'], ['faq', 'FAQ']];

const FAQ = [
  ['Como o agente encontra ferramentas e skills?', 'list_mcp_tools mostra os MCPs e tools liberados para a credencial, com busca e detalhe sob demanda. call_mcp_tool executa a ferramenta escolhida. Para skills, o agente busca instruções e baixa os arquivos da revisão quando precisa. Assim, descobre o que precisa na hora, sem carregar centenas de schemas no contexto.'],
  ['Que tipos de MCP posso instalar?', 'Pacotes npm (npx) e PyPI (uvx) do catálogo, inclusive os publicados a partir de repositórios do GitHub, e MCPs remotos por HTTP ou SSE com headers ou OAuth.'],
  ['Como funciona o OAuth de MCPs de terceiros?', 'O Plugway é o cliente OAuth: descobre o servidor de autorização, registra o client (DCR) ou usa o client do seu app, faz o fluxo com PKCE e guarda os tokens cifrados, renovando sozinho. Você só clica em Autorizar.'],
  ['Meus segredos ficam seguros?', 'O token de acesso é exibido uma vez na criação. Os campos secretos de uma instalação ficam mascarados depois de salvos. Pacotes rodam isolados em nsjail, sem acesso à rede interna.'],
  ['Quais clientes funcionam?', 'Qualquer cliente MCP com Streamable HTTP: Claude Code, Claude, Cursor, VS Code, Codex e outros. Para clientes só-stdio, use a ponte mcp-remote.'],
  ['Vocês guardam o conteúdo das chamadas?', 'O histórico mantém por 30 dias o nome da ferramenta, status, duração, volume e mensagens de erro. Os corpos completos das chamadas ficam fora do histórico.'],
];

export default function Landing() {
  return (
    <div className="bg-[var(--background)]">
      <div className="ink relative overflow-hidden">
        <header className="relative z-10 mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Logo tone="light" />
          <nav aria-label="Seções" className="hidden items-center gap-7 text-[13.5px] text-white/80 md:flex">
            {sections.map(([id, label]) => <a key={id} href={`#${id}`} className="transition-colors hover:text-white">{label}</a>)}
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className="inline-flex h-10 items-center rounded-[10px] px-3 text-[13.5px] text-white/80 transition-colors hover:text-white">
              Entrar
            </Link>
            <Link href="/register" className="inline-flex h-10 items-center rounded-[10px] bg-white px-3.5 text-[13.5px] font-medium text-[#0B0A1A] transition-colors hover:bg-white/90">
              Começar
            </Link>
          </div>
        </header>
        <details className="relative z-10 mx-4 border-y border-white/20 text-sm text-white/85 md:hidden">
          <summary className="cursor-pointer py-3">Explorar o Plugway</summary>
          <nav aria-label="Seções da página" className="mb-2 grid grid-cols-2">
            {sections.map(([id, label]) => <a key={id} href={`#${id}`} className="rounded px-2 py-3 hover:bg-white/10">{label}</a>)}
          </nav>
        </details>

        <div className="relative z-10 mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[1.05fr_1fr]">
          <div>
            <h1 className="max-w-[18ch] text-balance text-[clamp(2.65rem,5.2vw,4.8rem)] font-semibold leading-[1.02] tracking-[-0.04em] text-white">
              Conecte seus agentes a ferramentas, APIs e skills.
            </h1>
            <p className="mt-6 max-w-lg text-[1.08rem] leading-7 text-white/80">
              Use um único endereço MCP. Escolha quais conectores, endpoints e skills cada credencial libera e acompanhe as chamadas pelo painel.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/register" className={`${cta} bg-[var(--golden)] text-[#191711] hover:bg-[#ffd185]`}>
                Criar meu hub <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <a href="#clientes" className={`${cta} border border-white/30 text-white hover:bg-white/10`}>
                Ver como conectar
              </a>
            </div>
          </div>
          <figure className="min-w-0">
            <figcaption className="mb-3 flex items-center gap-2 text-sm text-white/75"><Terminal size={16} aria-hidden="true" /> Exemplo de chamada pelo agente</figcaption>
            <AgentTerminal />
          </figure>
        </div>
      </div>

      {/* Faixa de recursos */}
      <div className="mx-auto grid max-w-6xl grid-cols-2 gap-px overflow-hidden px-4 py-12 sm:px-6 md:grid-cols-4">
        {[
          [Layers, 'Descoberta progressiva', 'O agente encontra a ferramenta quando precisa.'],
          [KeyRound, 'Escopo por credencial', 'Cada token libera só o que você escolher.'],
          [ShieldCheck, 'Sandbox e cifragem', 'nsjail, AES-256-GCM e versões fixadas.'],
          [Gauge, 'Observabilidade', 'Chamadas, erros e latência por MCP.'],
        ].map(([Icon, t, d]) => {
          const I = Icon as typeof Layers;
          return (
            <div key={t as string} className="p-4">
              <I className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" strokeWidth={1.75} />
              <p className="mt-3 text-[14px] font-semibold text-[var(--title)]">{t as string}</p>
              <p className="mt-1 text-[13px] leading-5 text-[var(--muted)]">{d as string}</p>
            </div>
          );
        })}
      </div>

      <Section
        id="mcps"
        eyebrow="MCPs"
        title="Monte o catálogo que seus agentes podem usar."
        sub="Instale um conector do catálogo, conecte um servidor MCP por URL ou cadastre endpoints da sua API REST."
        bullets={['Pacotes npm e PyPI com versão fixada e revisão', 'MCPs remotos via HTTP ou SSE', 'Campos obrigatórios e segredos claramente marcados', 'Status ao vivo: saudável, com erro ou aguardando autorização']}
      >
        <InstallationMockup />
      </Section>

      <Section
        id="credenciais"
        eyebrow="Credenciais"
        title="Cada agente vê só o que precisa."
        sub="Crie tokens de acesso, cada um com o seu conjunto de MCPs. Ou conecte pelo OAuth e escolha os MCPs na tela de consentimento."
        bullets={['Tokens plw_ exibidos uma única vez', 'OAuth 2.1 com PKCE para Claude e outros clientes', 'Revogue ou mude o escopo a qualquer momento']}
        reverse
      >
        <CredentialsMockup />
      </Section>

      <Section
        eyebrow="OAuth de terceiros"
        title="Autorize MCPs com OAuth sem expor nada."
        sub="Linear, Notion, Sentry e outros MCPs remotos pedem OAuth. O Plugway faz o fluxo inteiro por você e guarda os tokens cifrados."
        bullets={['Registro dinâmico (DCR) ou o client do seu próprio app OAuth', 'Autorização vinculada à conta e à instalação', 'Renovação automática e botão de desconectar']}
      >
        <OAuthMockup />
      </Section>

      <Section
        id="observabilidade"
        eyebrow="Observabilidade"
        title="Saiba o que seus agentes fazem."
        sub="Compare o volume de chamadas, encontre as ferramentas com mais erros e abra os detalhes de uma execução. O histórico guarda metadados por 30 dias."
        bullets={['Taxa de erro, p50 e p95 por período', 'Ranking de tools e MCPs mais usados', 'Histórico e mensagens de erro por 30 dias']}
        reverse
      >
        <ObservabilityMockup />
      </Section>

      <Section eyebrow="Segurança" title="Isolado por padrão." sub="Rodar código de terceiros exige cuidado. Cada camada do Plugway parte do princípio de que um MCP pode se comportar mal.">
        <SandboxMockup />
      </Section>

      <section id="clientes" className="border-t border-[var(--border)] bg-[var(--surface-footer)] py-20 sm:py-24">
        <div className="mx-auto max-w-4xl px-4 sm:px-6">
          <div className="text-center">
            <p className="eyebrow text-[var(--accent)]">Clientes</p>
            <h2 className="section-title mt-3">Conecte o cliente que você já usa.</h2>
            <p className="mx-auto mt-4 max-w-lg text-[16px] leading-7 text-[var(--muted)]">
              Copie a configuração do seu cliente. Com OAuth, nem precisa de token: o cliente abre o Plugway e você escolhe os MCPs.
            </p>
          </div>
          <div className="mt-10 rounded-[16px] border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-6">
            <ClientSnippets />
          </div>
        </div>
      </section>

      <section id="faq" className="border-t border-[var(--border)] py-20 sm:py-24">
        <div className="mx-auto max-w-3xl px-4 sm:px-6">
          <p className="eyebrow text-[var(--accent)]">FAQ</p>
          <h2 className="section-title mt-3">Perguntas frequentes.</h2>
          <div className="mt-8 divide-y divide-[var(--border)] border-y border-[var(--border)]">
            {FAQ.map(([q, a]) => (
              <details key={q} className="group py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-medium text-[var(--title)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]">
                  {q}
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-[var(--border)] text-[var(--muted)] transition-transform duration-200 group-open:rotate-45" aria-hidden="true">
                    +
                  </span>
                </summary>
                <p className="mt-3 text-[14.5px] leading-6 text-[var(--muted)]">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="px-4 pb-20 sm:px-6">
        <div className="ink relative mx-auto max-w-6xl overflow-hidden rounded-[20px] px-6 py-16 text-center">
          <div className="relative">
            <Boxes className="mx-auto h-8 w-8 text-[var(--golden)]" aria-hidden="true" strokeWidth={1.5} />
            <h2 className="mt-4 text-[clamp(26px,3.4vw,38px)] font-semibold tracking-[-0.03em] text-white">Qual ferramenta seu agente precisa acessar primeiro?</h2>
            <p className="mx-auto mt-3 max-w-md text-[15px] text-white/65">Crie a conta, instale o primeiro MCP e conecte seu agente.</p>
            <Link href="/register" className={`${cta} mt-8 bg-white text-[#0B0A1A] hover:bg-white/90`}>
              Criar minha conta <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-[var(--border)]">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-[13px] text-[var(--muted)] sm:flex-row sm:px-6">
          <nav aria-label="Informações legais" className="flex flex-wrap justify-center gap-x-5 gap-y-2 sm:order-1">
            <Link href="/privacy" className="hover:text-[var(--title)]">Política de Privacidade</Link>
            <Link href="/terms" className="hover:text-[var(--title)]">Termos de Serviço</Link>
          </nav>
          <Logo />
          <p>© {new Date().getFullYear()} Lecabe. Plugway · Conectores MCP e APIs REST.</p>
          <div className="flex gap-5">
            <Link href="/login" className="hover:text-[var(--title)]">Entrar</Link>
            <Link href="/register" className="hover:text-[var(--title)]">Criar conta</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
