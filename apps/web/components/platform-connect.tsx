'use client';

import { useEffect, useState } from 'react';
import { ExternalLink, Terminal } from 'lucide-react';
import { CodeBlock } from '@/components/copy-button';
import { cn } from '@/lib/utils';

export const CLIENTS = ['cursor', 'vscode', 'claude', 'claude-code', 'codex', 'other'] as const;
export type ClientId = (typeof CLIENTS)[number];

export const SCOPES = ['local', 'user', 'project'] as const;
export type Scope = (typeof SCOPES)[number];

export function mcpEndpoint() {
  if (typeof window === 'undefined') return 'https://plugway.lecabe.com.br/mcp';
  return `${window.location.origin}/mcp`;
}

function toBase64(input: string) {
  if (typeof window === 'undefined') return '';
  try {
    return window.btoa(unescape(encodeURIComponent(input)));
  } catch {
    return '';
  }
}

function cursorDeepLink(url: string, token?: string) {
  const cfg = token ? { url, headers: { Authorization: `Bearer ${token}` } } : { url };
  return `cursor://anysphere.cursor-deeplink/mcp/install?name=plugway&config=${encodeURIComponent(toBase64(JSON.stringify(cfg)))}`;
}

function vscodeDeepLink(url: string, token?: string) {
  const cfg = { name: 'plugway', type: 'http', url, ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}) };
  return `vscode:mcp/install?${encodeURIComponent(JSON.stringify(cfg))}`;
}

function CursorLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none">
      <path d="M12 2L20.5 7V17L12 22L3.5 17V7L12 2Z" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
      <path d="M12 2V12M12 12L20.5 7M12 12L3.5 7M12 12V22" stroke="currentColor" strokeWidth="1.5" opacity="0.7" />
      <path d="M12 6.5L17 9.5L12 17.5L10.5 12.2L6.5 9.5L12 6.5Z" fill="currentColor" />
    </svg>
  );
}

function VsCodeLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      <path d="M17.5 2.5L21.5 4.4V19.6L17.5 21.5L9.2 14.3L4.4 18L2.5 16.9V7.1L4.4 6L9.2 9.7L17.5 2.5ZM17.5 6.8L11.5 12L17.5 17.2V6.8ZM4.7 9.1V14.9L7.6 12L4.7 9.1Z" />
    </svg>
  );
}

function ClaudeLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="currentColor">
      <path d="M12 2.5L13.8 8.7L19.4 5.4L15.7 10.7L22 12L15.7 13.3L19.4 18.6L13.8 15.3L12 21.5L10.2 15.3L4.6 18.6L8.3 13.3L2 12L8.3 10.7L4.6 5.4L10.2 8.7L12 2.5Z" />
    </svg>
  );
}

function OpenAiLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={className} fill="none" stroke="currentColor" strokeWidth="1.7">
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 3.2A4.4 4.4 0 0 1 16.2 7.5L14.5 10.5M19.6 7.6A4.4 4.4 0 0 1 17.9 13.4L14.8 13.4M19.6 16.4A4.4 4.4 0 0 1 13.8 17.8L12 15.2M12 20.8A4.4 4.4 0 0 1 7.8 16.5L9.5 13.5M4.4 16.4A4.4 4.4 0 0 1 6.1 10.6L9.2 10.6M4.4 7.6A4.4 4.4 0 0 1 10.2 6.2L12 8.8" strokeLinecap="round" />
    </svg>
  );
}

interface PlatformMeta {
  id: ClientId;
  label: string;
  subtitle: string;
  bg: string;
  hoverBg: string;
  fg: string;
  logo: (props: { className?: string }) => React.ReactNode;
  deepLink?: (url: string, token?: string) => string;
  deepLinkLabel?: string;
}

const PLATFORMS: PlatformMeta[] = [
  {
    id: 'cursor',
    label: 'Cursor',
    subtitle: 'Instalação em 1 clique',
    bg: '#18181B',
    hoverBg: '#27272A',
    fg: '#FFFFFF',
    logo: CursorLogo,
    deepLink: cursorDeepLink,
    deepLinkLabel: 'Abrir no Cursor',
  },
  {
    id: 'vscode',
    label: 'VS Code',
    subtitle: 'Instalação em 1 clique',
    bg: '#007ACC',
    hoverBg: '#0062A3',
    fg: '#FFFFFF',
    logo: VsCodeLogo,
    deepLink: vscodeDeepLink,
    deepLinkLabel: 'Abrir no VS Code',
  },
  {
    id: 'claude',
    label: 'Claude',
    subtitle: 'App / Web via OAuth',
    bg: '#D97757',
    hoverBg: '#C46445',
    fg: '#FFFFFF',
    logo: ClaudeLogo,
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    subtitle: 'CLI via terminal',
    bg: '#B85A3A',
    hoverBg: '#A14D30',
    fg: '#FFFFFF',
    logo: ClaudeLogo,
  },
  {
    id: 'codex',
    label: 'Codex',
    subtitle: 'OpenAI Codex CLI',
    bg: '#10A37F',
    hoverBg: '#0D8A6B',
    fg: '#FFFFFF',
    logo: OpenAiLogo,
  },
  {
    id: 'other',
    label: 'Outro cliente',
    subtitle: 'HTTP / mcp-remote',
    bg: '#0F3D3A',
    hoverBg: '#0B2E2C',
    fg: '#FAF7F2',
    logo: ({ className }) => <Terminal className={className} aria-hidden="true" />,
  },
];

const SCOPE_INFO: Record<Scope, { label: string; hint: string }> = {
  local: { label: 'Local', hint: 'Padrão. Só você, no projeto atual (~/.claude.json).' },
  user: { label: 'Usuário', hint: 'Só você, em todos os projetos desta máquina.' },
  project: {
    label: 'Projeto',
    hint: 'Todo o time: grava .mcp.json na raiz do repositório usando ${PLUGWAY_TOKEN}.',
  },
};

const FILE_HINT: Partial<Record<ClientId, string>> = {
  cursor: '~/.cursor/mcp.json',
  vscode: '.vscode/mcp.json',
};

function claudeCode(url: string, scope: Scope, token?: string) {
  const base = `claude mcp add --transport http --scope ${scope} plugway ${url}`;
  if (!token) return base;
  return scope === 'project'
    ? `${base} --header 'Authorization: Bearer \${PLUGWAY_TOKEN}'`
    : `${base} --header "Authorization: Bearer ${token}"`;
}

function snippet(client: ClientId, url: string, token: string | undefined, scope: Scope) {
  const t = token ?? 'plw_SEU_TOKEN';
  switch (client) {
    case 'claude-code':
      return claudeCode(url, scope, token);
    case 'claude':
      return `Configurações → Conectores → Adicionar conector personalizado\n\nNome: Plugway\nURL:  ${url}\n\nO Claude abre o Plugway para você escolher quais conectores liberar (OAuth).`;
    case 'cursor':
      return JSON.stringify(
        { mcpServers: { plugway: token ? { url, headers: { Authorization: `Bearer ${t}` } } : { url } } },
        null,
        2,
      );
    case 'vscode':
      return JSON.stringify(
        { servers: { plugway: { type: 'http', url, ...(token ? { headers: { Authorization: `Bearer ${t}` } } : {}) } } },
        null,
        2,
      );
    case 'codex':
      return `# ~/.codex/config.toml\n[mcp_servers.plugway]\nurl = "${url}"\nbearer_token_env_var = "PLUGWAY_TOKEN"\n\n# no shell:\nexport PLUGWAY_TOKEN=${t}`;
    case 'other':
      return `Transporte: Streamable HTTP\nURL:        ${url}\nHeader:     Authorization: Bearer ${t}\n\nSem suporte a HTTP? Use a ponte stdio:\nnpx -y mcp-remote ${url} --header "Authorization: Bearer ${t}"`;
  }
}

/**
 * Botões oficiais com logo e cor de cada plataforma + deep link direto quando suportado
 * (Cursor, VS Code) e instruções/snippet manual logo abaixo.
 */
export function PlatformConnect({
  token,
  initial = 'cursor',
  className,
}: {
  token?: string;
  initial?: ClientId;
  className?: string;
}) {
  const [selected, setSelected] = useState<ClientId>(initial);
  const [scope, setScope] = useState<Scope>('local');
  const [url, setUrl] = useState('https://plugway.lecabe.com.br/mcp');

  useEffect(() => setUrl(mcpEndpoint()), []);

  const current = PLATFORMS.find((p) => p.id === selected) ?? PLATFORMS[0];
  const deepUrl = current.deepLink ? current.deepLink(url, token) : null;

  return (
    <div className={cn('space-y-4', className)}>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Plataformas suportadas">
        {PLATFORMS.map((p) => {
          const Logo = p.logo;
          const active = selected === p.id;
          return (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setSelected(p.id)}
              style={{
                backgroundColor: p.bg,
                color: p.fg,
              }}
              className={cn(
                'group inline-flex h-10 cursor-pointer items-center gap-2.5 rounded-[var(--radius-control)] px-3.5 text-[13px] font-medium transition-all focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]',
                active ? 'ring-2 ring-[#F4B13B] ring-offset-2 ring-offset-[var(--background)]' : 'opacity-85 hover:opacity-100',
              )}
            >
              <Logo className="h-4 w-4 shrink-0" />
              <span>{p.label}</span>
            </button>
          );
        })}
      </div>

      <div className="border-t border-[var(--border)] pt-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[13.5px] font-semibold text-[var(--title)]">
              {current.label} <span className="font-normal text-[var(--muted)]">· {current.subtitle}</span>
            </p>
            {FILE_HINT[selected] && (
              <p className="mt-0.5 text-[12px] text-[var(--muted)]">
                Configuração manual em <code className="code-block text-[var(--title)]">{FILE_HINT[selected]}</code>
              </p>
            )}
          </div>
          {deepUrl && (
            <a
              href={deepUrl}
              style={{ backgroundColor: current.bg, color: current.fg }}
              className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-control)] px-3.5 text-[13px] font-medium transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]"
            >
              <current.logo className="h-4 w-4 shrink-0" />
              <span>{current.deepLinkLabel}</span>
              <ExternalLink className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
            </a>
          )}
        </div>

        {selected === 'claude-code' && (
          <div className="mb-3">
            <div
              role="radiogroup"
              aria-label="Escopo da instalação"
              className="inline-flex rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-0.5"
            >
              {SCOPES.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={scope === s}
                  onClick={() => setScope(s)}
                  className={cn(
                    'h-7 cursor-pointer rounded-[6px] px-3 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]',
                    scope === s ? 'bg-[var(--surface)] text-[var(--title)]' : 'text-[var(--muted)] hover:text-[var(--title)]',
                  )}
                >
                  {SCOPE_INFO[s].label}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[12px] text-[var(--muted)]">{SCOPE_INFO[scope].hint}</p>
          </div>
        )}

        <CodeBlock code={snippet(selected, url, token, scope)} />

        {selected === 'claude-code' && token && scope === 'project' && (
          <div className="mt-2 grid gap-1.5">
            <p className="text-[12px] text-[var(--muted)]">Defina a variável antes de abrir o Claude Code:</p>
            <CodeBlock code={`export PLUGWAY_TOKEN=${token}`} />
            <p className="text-[12px] text-[var(--muted)]">PowerShell:</p>
            <CodeBlock code={`$env:PLUGWAY_TOKEN = "${token}"`} />
          </div>
        )}
        {selected === 'claude-code' && !token && (
          <p className="mt-2 text-[12px] text-[var(--muted)]">
            Depois rode <code className="code-block">/mcp</code> no Claude Code e autorize no navegador (OAuth).
          </p>
        )}
      </div>
    </div>
  );
}
