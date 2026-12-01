import { Activity, Check, KeyRound, Lock, Package, ShieldCheck } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Mockups da landing: UI realista do produto, não screenshot. */

function Frame({ children, className, url }: { children: React.ReactNode; className?: string; url?: string }) {
  return (
    <div className={cn('overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--surface)]', className)}>
      {url && (
        <div className="flex items-center gap-2 border-b border-[var(--border)] bg-[var(--surface-footer)] px-3 py-2">
          <span className="flex gap-1" aria-hidden="true">
            <i className="h-2 w-2 rounded-full bg-[#e4e4e7]" />
            <i className="h-2 w-2 rounded-full bg-[#e4e4e7]" />
            <i className="h-2 w-2 rounded-full bg-[#e4e4e7]" />
          </span>
          <span className="truncate rounded-md bg-[var(--surface)] px-2 py-0.5 text-[11px] text-[var(--muted)] ring-1 ring-[var(--border)]">{url}</span>
        </div>
      )}
      {children}
    </div>
  );
}

function Pill({ tone, children }: { tone: 'ok' | 'warn' | 'violet' | 'muted'; children: React.ReactNode }) {
  const map = {
    ok: 'bg-[var(--positive-soft)] text-[var(--positive)]',
    warn: 'bg-[var(--warning-soft)] text-[var(--warning)]',
    violet: 'bg-[var(--accent-soft)] text-[var(--accent-strong)]',
    muted: 'bg-[var(--surface-muted)] text-[var(--muted)]',
  };
  return (
    <span className={cn('inline-flex h-5 items-center gap-1 rounded-full px-2 text-[11px] font-medium', map[tone])}>
      {tone !== 'violet' && tone !== 'muted' && <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />}
      {children}
    </span>
  );
}

/** Hero: conversa do agente com o hub. */
export function AgentTerminal() {
  return (
    <div className="overflow-hidden rounded-[16px] border border-white/10 bg-[#121415] text-left backdrop-blur">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
        <span className="flex gap-1.5" aria-hidden="true">
          <i className="h-2.5 w-2.5 rounded-full bg-white/15" />
          <i className="h-2.5 w-2.5 rounded-full bg-white/15" />
          <i className="h-2.5 w-2.5 rounded-full bg-white/15" />
        </span>
        <span className="code-block text-[11px] text-white/65">agente → plugway.lecabe.com.br/mcp</span>
        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" aria-hidden="true" /> conectado
        </span>
      </div>
      <pre className="code-block whitespace-pre-wrap [overflow-wrap:anywhere] px-5 py-4 text-[12px] leading-[1.75] text-white/80">
        <span className="text-[#f5c77e]">→ list_mcp_tools</span>()
        {'\n'}
        <span className="text-white/65">{'{'} mcps: [</span>
        {'\n'}
        <span className="text-white/65">{'  { '}</span>mcp: <span className="text-[#7ee7f5]">&quot;github&quot;</span>, tools: [create_issue, search_code, …] <span className="text-white/65">{'},'}</span>
        {'\n'}
        <span className="text-white/65">{'  { '}</span>mcp: <span className="text-[#7ee7f5]">&quot;postgres&quot;</span>, tools: [query, list_tables] <span className="text-white/65">{'},'}</span>
        {'\n'}
        <span className="text-white/65">{'  { '}</span>mcp: <span className="text-[#7ee7f5]">&quot;notion&quot;</span>, tools: [search, create_page, …] <span className="text-white/65">{'}'}</span>
        {'\n'}
        <span className="text-white/65">{'] }'}</span>
        {'\n\n'}
        <span className="text-[#f5c77e]">→ call_mcp_tool</span>({'{'} mcp: <span className="text-[#7ee7f5]">&quot;github&quot;</span>, tool: <span className="text-[#7ee7f5]">&quot;create_issue&quot;</span>, arguments: {'{ … }'} {'}'})
        {'\n'}
        <span className="text-emerald-300">✓ issue #482 criada</span> <span className="text-white/65">· 412 ms</span>
      </pre>
    </div>
  );
}

export function InstallationMockup() {
  return (
    <Frame url="plugway.lecabe.com.br/installations/github">
      <div className="flex items-center gap-3 border-b border-[var(--border)] px-5 py-4">
        <span className="grid h-9 w-9 place-items-center rounded-lg bg-[var(--surface-muted)]">
          <Package className="h-4 w-4 text-[var(--title)]" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-[var(--title)]">GitHub</p>
          <p className="code-block truncate text-[11px] text-[var(--muted)]">@modelcontextprotocol/server-github@2025.4.8</p>
        </div>
        <Pill tone="ok">Saudável</Pill>
      </div>
      <div className="grid grid-cols-1 gap-4 px-5 py-4">
        <div className="flex items-center justify-between text-[12px]">
          <span className="text-[var(--muted)]">Tools descobertas</span>
          <span className="font-semibold text-[var(--title)]">26</span>
        </div>
        {[
          ['GITHUB_PERSONAL_ACCESS_TOKEN', '••••••••••••••••ab3f'],
          ['GITHUB_HOST', 'github.com'],
        ].map(([k, v], i) => (
          <div key={k} className="grid min-w-0 grid-cols-1 gap-1.5">
            <span className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-medium text-[var(--title)]">
              {k}
              {i === 0 && <Pill tone="warn">Obrigatório</Pill>}
            </span>
            <span className="code-block flex h-8 items-center rounded-md border border-[var(--border)] px-2.5 text-[11.5px] text-[var(--text)]">{v}</span>
          </div>
        ))}
        <div className="flex gap-2 pt-1">
          <span className="inline-flex h-8 items-center rounded-md bg-[var(--accent)] px-3 text-[12px] font-medium text-white">Salvar</span>
          <span className="inline-flex h-8 items-center rounded-md border border-[var(--border)] px-3 text-[12px] font-medium text-[var(--title)]">
            Ver logs
          </span>
        </div>
      </div>
    </Frame>
  );
}

export function CredentialsMockup() {
  return (
    <Frame url="plugway.lecabe.com.br/credentials">
      <div className="divide-y divide-[var(--border)]">
        {[
          { name: 'Claude Code · notebook', prefix: 'plw_9fK2aQ…', mcps: ['github', 'postgres', 'sentry'], type: 'Token', used: 'há 2 min' },
          { name: 'Claude', prefix: 'plw_oa_X1p…', mcps: ['notion', 'gmail'], type: 'OAuth', used: 'há 1 h' },
          { name: 'Cursor · CI', prefix: 'plw_Lm0wB…', mcps: ['github'], type: 'Token', used: 'ontem' },
        ].map((g) => (
          <div key={g.name} className="flex items-center gap-3 px-5 py-3.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-strong)]">
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-[13px] font-medium text-[var(--title)]">
                {g.name} <Pill tone={g.type === 'OAuth' ? 'violet' : 'muted'}>{g.type}</Pill>
              </p>
              <p className="mt-1 flex flex-wrap gap-1">
                {g.mcps.map((m) => (
                  <span key={m} className="code-block rounded border border-[var(--border)] px-1.5 text-[10.5px] text-[var(--text)]">
                    {m}
                  </span>
                ))}
              </p>
            </div>
            <div className="hidden text-right sm:block">
              <p className="code-block text-[11px] text-[var(--muted)]">{g.prefix}</p>
              <p className="text-[11px] text-[var(--placeholder)]">{g.used}</p>
            </div>
          </div>
        ))}
      </div>
    </Frame>
  );
}

export function OAuthMockup() {
  return (
    <Frame url="plugway.lecabe.com.br/installations/linear">
      <div className="px-5 py-5">
        <div className="flex items-center justify-between">
          <p className="text-[14px] font-semibold text-[var(--title)]">Linear</p>
          <Pill tone="ok">Conectado</Pill>
        </div>
        <ol className="mt-4 grid gap-3">
          {[
            ['Descoberta do servidor de autorização', 'RFC 9728 · metadata'],
            ['Registro do client (DCR) ou client próprio', 'Client ID do seu app OAuth'],
            ['Você autoriza no provedor', 'PKCE · state assinado'],
            ['Tokens cifrados e renovados sozinhos', 'AES-256-GCM · refresh automático'],
          ].map(([t, d]) => (
            <li key={t} className="flex gap-3">
              <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-[var(--positive-soft)] text-[var(--positive)]">
                <Check className="h-3 w-3" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-[12.5px] font-medium text-[var(--title)]">{t}</span>
                <span className="block text-[11.5px] text-[var(--muted)]">{d}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </Frame>
  );
}

export function ObservabilityMockup() {
  const bars = [32, 48, 41, 66, 58, 74, 88, 61, 79, 95, 70, 84];
  return (
    <Frame>
      <div className="grid grid-cols-3 divide-x divide-[var(--border)] border-b border-[var(--border)]">
        {[
          ['Chamadas', '12.480'],
          ['Taxa de erro', '0,8%'],
          ['p95', '640 ms'],
        ].map(([k, v]) => (
          <div key={k} className="px-4 py-3">
            <p className="text-[11px] text-[var(--muted)]">{k}</p>
            <p className="mt-0.5 text-[18px] font-semibold tracking-[-0.02em] text-[var(--title)] tabular">{v}</p>
          </div>
        ))}
      </div>
      <div className="flex h-24 items-end gap-1.5 border-b border-[var(--border)] px-4 pb-3 pt-4" aria-hidden="true">
        {bars.map((h, i) => (
          <span key={i} className="flex-1 rounded-sm bg-[var(--accent)]" style={{ height: `${h}%`, opacity: 0.35 + (h / 100) * 0.65 }} />
        ))}
      </div>
      <div className="divide-y divide-[var(--border)]">
        {[
          ['github', '5.210 chamadas', 'ok'],
          ['postgres', '3.904 chamadas', 'ok'],
          ['notion', '1.122 chamadas', 'warn'],
        ].map(([m, c, s]) => (
          <div key={m} className="flex items-center justify-between px-4 py-2.5">
            <span className="flex items-center gap-2 text-[12.5px] font-medium text-[var(--title)]">
              <Activity className="h-3.5 w-3.5 text-[var(--muted)]" aria-hidden="true" /> {m}
            </span>
            <span className="flex items-center gap-3">
              <span className="text-[11.5px] text-[var(--muted)] tabular">{c}</span>
              {s === 'ok' ? <Pill tone="ok">Saudável</Pill> : <Pill tone="warn">Instável</Pill>}
            </span>
          </div>
        ))}
      </div>
    </Frame>
  );
}

export function SandboxMockup() {
  return (
    <div className="grid gap-2.5 sm:grid-cols-2">
      {[
        [ShieldCheck, 'Sandbox nsjail', 'Cada MCP de pacote roda isolado, com uid próprio, FS somente leitura e limites de memória, PIDs e CPU.'],
        [Lock, 'Rede bloqueada para dentro', 'Os processos só saem para a internet pública. Rede interna, metadata de nuvem e o próprio Plugway ficam fora.'],
        [KeyRound, 'Segredos cifrados', 'Tokens, headers e variáveis ficam cifrados com AES-256-GCM e nunca voltam para a tela.'],
        [Package, 'Versões fixadas e revisadas', 'Todo pacote do catálogo tem versão exata e passa por aprovação antes de rodar.'],
      ].map(([Icon, t, d]) => {
        const I = Icon as typeof ShieldCheck;
        return (
          <div key={t as string} className="rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-4">
            <I className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            <p className="mt-3 text-[13.5px] font-semibold text-[var(--title)]">{t as string}</p>
            <p className="mt-1 text-[12.5px] leading-5 text-[var(--muted)]">{d as string}</p>
          </div>
        );
      })}
    </div>
  );
}
