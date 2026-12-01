import Link from 'next/link';
import { ArrowRight, Boxes, Check, Gauge, KeyRound, Layers, ShieldCheck, Terminal } from 'lucide-react';
import { Logo } from '@/components/brand';
import { ClientSnippets } from '@/components/client-snippets';
import { AgentTerminal, CredentialsMockup, InstallationMockup, OAuthMockup, ObservabilityMockup, SandboxMockup } from '@/components/landing/mockups';

const cta =
  'inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-[10px] px-5 text-[14px] font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]';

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

const FAQ = [
  ['O que são as duas tools?', 'list_mcp_tools mostra os MCPs e tools liberados para a credencial, com busca e detalhe sob demanda. call_mcp_tool executa qualquer uma delas. O agente descobre o que precisa na hora, sem carregar centenas de schemas no contexto.'],
  ['Que tipos de MCP posso instalar?', 'Pacotes npm (npx) e PyPI (uvx) do catálogo, inclusive os publicados a partir de repositórios do GitHub, e MCPs remotos por HTTP ou SSE com headers ou OAuth.'],
  ['Como funciona o OAuth de MCPs de terceiros?', 'O Plugway é o cliente OAuth: descobre o servidor de autorização, registra o client (DCR) ou usa o client do seu app, faz o fluxo com PKCE e guarda os tokens cifrados, renovando sozinho. Você só clica em Autorizar.'],
  ['Meus segredos ficam seguros?', 'Tokens, headers e variáveis são cifrados com AES-256-GCM e nunca voltam para a interface. Pacotes rodam isolados em nsjail, sem acesso à rede interna.'],
  ['Quais clientes funcionam?', 'Qualquer cliente MCP com Streamable HTTP: Claude Code, Claude, Cursor, VS Code, Codex e outros. Para clientes só-stdio, use a ponte mcp-remote.'],
  ['Vocês guardam o conteúdo das chamadas?', 'Não. Registramos só metadados (tool, status, duração, tamanho) por 30 dias, para o painel de observabilidade.'],
];

export default function Landing() {
  return (
    <div className="bg-white">
      {/* Hero escuro com grade de pontos */}
      <div className="ink relative overflow-hidden">
        <div className="dot-grid fade-bottom absolute inset-0" aria-hidden="true" />
        <div className="glow-violet absolute inset-0" aria-hidden="true" />

        <header className="relative z-10 mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Logo tone="light" />
          <nav aria-label="Seções" className="hidden items-center gap-7 text-[13.5px] text-white/70 md:flex">
            <a href="#mcps" className="transition-colors hover:text-white">MCPs</a>
            <a href="#credenciais" className="transition-colors hover:text-white">Credenciais</a>
            <a href="#observabilidade" className="transition-colors hover:text-white">Observabilidade</a>
            <a href="#clientes" className="transition-colors hover:text-white">Clientes</a>
            <a href="#faq" className="transition-colors hover:text-white">FAQ</a>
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

        <div className="relative z-10 mx-auto max-w-6xl px-4 pb-20 pt-16 text-center sm:px-6 sm:pt-24">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[12px] text-white/75">
            <span className="h-1.5 w-1.5 rounded-full bg-[#22D3EE]" aria-hidden="true" /> 2 tools no agente. Todos os MCPs atrás delas.
          </span>
          <h1 className="mx-auto mt-6 max-w-3xl text-[clamp(36px,6vw,64px)] font-semibold leading-[1.04] tracking-[-0.04em] text-white">
            Todos os seus MCPs.
            <br />
            <span className="bg-gradient-to-r from-[#B7AEFF] to-[#7EE7F5] bg-clip-text text-transparent">Um endpoint só.</span>
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-[16.5px] leading-7 text-white/65">
            Instale MCPs de npm, PyPI, GitHub ou remotos. Libere por credencial. Conecte qualquer agente com <code className="code-block text-white/85">list_mcp_tools</code> e{' '}
            <code className="code-block text-white/85">call_mcp_tool</code>, sem lotar o contexto.
          </p>
          <div className="mt-9 flex flex-col justify-center gap-3 sm:flex-row">
            <Link href="/register" className={`${cta} bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]`}>
              Criar meu hub <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <a href="#clientes" className={`${cta} border border-white/15 text-white hover:bg-white/5`}>
              <Terminal className="h-4 w-4" aria-hidden="true" /> Ver como conectar
            </a>
          </div>
          <div className="mx-auto mt-16 max-w-3xl">
            <AgentTerminal />
          </div>
        </div>
      </div>

      {/* Faixa de recursos */}
      <div className="mx-auto grid max-w-6xl grid-cols-2 gap-px overflow-hidden px-4 py-12 sm:px-6 md:grid-cols-4">
        {[
          [Layers, 'Descoberta progressiva', 'O agente vê 2 tools, não 200.'],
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
        title="Instale uma vez. Use em todo lugar."
        sub="Escolha no catálogo ou aponte para um MCP remoto. O Plugway descobre as tools, mostra o que é obrigatório e mantém tudo saudável."
        bullets={['Pacotes npm e PyPI com versão fixada e revisão', 'MCPs remotos via HTTP ou SSE', 'Campos obrigatórios e segredos claramente marcados', 'Status ao vivo: saudável, com erro ou aguardando autorização']}
      >
        <InstallationMockup />
      </Section>

      <Section
        id="credenciais"
        eyebrow="Credenciais"
        title="Cada agente vê só o que precisa."
        sub="Crie quantos tokens quiser, cada um com o seu conjunto de MCPs. Ou conecte pelo OAuth e escolha os MCPs na tela de consentimento."
        bullets={['Tokens plw_ exibidos uma única vez', 'OAuth 2.1 com PKCE para Claude e outros clientes', 'Revogue ou mude o escopo a qualquer momento']}
        reverse
      >
        <CredentialsMockup />
      </Section>

      <Section
        eyebrow="OAuth de terceiros"
        title="Autorize MCPs com OAuth sem expor nada."
        sub="Linear, Notion, Sentry e outros MCPs remotos pedem OAuth. O Plugway faz o fluxo inteiro por você e guarda os tokens cifrados."
        bullets={['Registro dinâmico (DCR) ou o client do seu próprio app OAuth', 'state assinado e vinculado à sua sessão', 'Renovação automática e botão de desconectar']}
      >
        <OAuthMockup />
      </Section>

      <Section
        id="observabilidade"
        eyebrow="Observabilidade"
        title="Saiba o que seus agentes fazem."
        sub="Cada chamada vira uma linha: tool, status, duração e tamanho. Sem guardar conteúdo."
        bullets={['Taxa de erro, p50 e p95 por período', 'Ranking de tools e MCPs mais usados', 'Retenção de 30 dias, só metadados']}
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
            <h2 className="section-title mt-3">Um comando. Todo cliente.</h2>
            <p className="mx-auto mt-4 max-w-lg text-[16px] leading-7 text-[var(--muted)]">
              Copie a configuração do seu cliente. Com OAuth, nem precisa de token: o cliente abre o Plugway e você escolhe os MCPs.
            </p>
          </div>
          <div className="mt-10 rounded-[16px] border border-[var(--border)] bg-white p-4 sm:p-6">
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
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-medium text-[var(--title)] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]">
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
          <div className="dot-grid absolute inset-0 opacity-70" aria-hidden="true" />
          <div className="glow-violet absolute inset-0" aria-hidden="true" />
          <div className="relative">
            <Boxes className="mx-auto h-8 w-8 text-[#B7AEFF]" aria-hidden="true" strokeWidth={1.5} />
            <h2 className="mt-4 text-[clamp(26px,3.4vw,38px)] font-semibold tracking-[-0.03em] text-white">Seu hub de MCPs em um minuto.</h2>
            <p className="mx-auto mt-3 max-w-md text-[15px] text-white/65">Crie a conta, instale o primeiro MCP e conecte seu agente.</p>
            <Link href="/register" className={`${cta} mt-8 bg-white text-[#0B0A1A] hover:bg-white/90`}>
              Começar grátis <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      <footer className="border-t border-[var(--border)]">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-[13px] text-[var(--muted)] sm:flex-row sm:px-6">
          <Logo />
          <p>© {new Date().getFullYear()} Lecabe. Plugway é um hub de MCPs.</p>
          <div className="flex gap-5">
            <Link href="/login" className="hover:text-[var(--title)]">Entrar</Link>
            <Link href="/register" className="hover:text-[var(--title)]">Criar conta</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
