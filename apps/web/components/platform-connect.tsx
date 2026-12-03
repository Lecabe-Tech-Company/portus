'use client';

import { useEffect, useState } from 'react';
import { Check, ExternalLink, Terminal, X } from 'lucide-react';
import { CodeBlock } from '@/components/copy-button';
import * as Popover from '@radix-ui/react-popover';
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

interface PlatformMeta {
  id: ClientId;
  label: string;
  subtitle: string;
  bg: string;
  fg: string;
  icon?: string;
  deepLink?: (url: string, token?: string) => string;
  deepLinkLabel?: string;
}

const PLATFORMS: PlatformMeta[] = [
  {
    id: 'cursor',
    label: 'Cursor',
    subtitle: 'Instalação em 1 clique',
    bg: '#14120B',
    fg: '#EDECEC',
    icon: '/platforms/cursor.svg',
    deepLink: cursorDeepLink,
    deepLinkLabel: 'Abrir no Cursor',
  },
  {
    id: 'vscode',
    label: 'VS Code',
    subtitle: 'Instalação em 1 clique',
    bg: '#0065A9',
    fg: '#FFFFFF',
    icon: '/platforms/vscode.svg',
    deepLink: vscodeDeepLink,
    deepLinkLabel: 'Abrir no VS Code',
  },
  {
    id: 'claude',
    label: 'Claude',
    subtitle: 'App / Web via OAuth',
    bg: '#FAF9F5',
    fg: '#141413',
    icon: '/platforms/claude.svg',
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    subtitle: 'CLI via terminal',
    bg: '#D97757',
    fg: '#141413',
    icon: '/platforms/claude-code.png',
  },
  {
    id: 'codex',
    label: 'Codex',
    subtitle: 'OpenAI Codex CLI',
    bg: '#000000',
    fg: '#FFFFFF',
    icon: '/platforms/codex.png',
  },
  {
    id: 'other',
    label: 'Outro cliente',
    subtitle: 'HTTP / mcp-remote',
    bg: 'var(--surface-muted)',
    fg: 'var(--title)',
  },
];

function PlatformIcon({ platform }: { platform: PlatformMeta }) {
  if (!platform.icon) return <Terminal aria-hidden="true" className="size-5 shrink-0" />;
  return (
    <img
      src={platform.icon}
      alt=""
      width={20}
      height={20}
      className={cn('size-5 shrink-0 object-contain', platform.id === 'vscode' && 'rounded-sm bg-white p-0.5')}
    />
  );
}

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
  popover = false,
  initial = 'cursor',
  className,
}: {
  token?: string;
  initial?: ClientId;
  popover?: boolean;
  className?: string;
}) {
  const [selected, setSelected] = useState<ClientId>(initial);
  const [scope, setScope] = useState<Scope>('local');
  const [url, setUrl] = useState('https://plugway.lecabe.com.br/mcp');

  useEffect(() => setUrl(mcpEndpoint()), []);

  const current = PLATFORMS.find((p) => p.id === selected) ?? PLATFORMS[0];
  const deepUrl = current.deepLink ? current.deepLink(url, token) : null;

  const instructions = (
    <div>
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
              className="inline-flex min-h-11 items-center gap-2 rounded-[var(--radius-control)] px-3.5 text-[13px] font-medium transition-opacity hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]"
            >
              <PlatformIcon platform={current} />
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
  );

  return (
    <div className={cn('space-y-4', className)}>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Plataformas suportadas">
        {PLATFORMS.map((p) => {
          const active = selected === p.id;
          const trigger = (
            <button
              key={p.id}
              type="button"
              aria-pressed={popover ? undefined : active}
              onClick={() => setSelected(p.id)}
              style={{
                backgroundColor: p.bg,
                color: p.fg,
              }}
              className={cn(
                'group inline-flex min-h-11 border border-[var(--border-strong)] cursor-pointer items-center gap-2.5 rounded-[var(--radius-control)] px-3.5 text-[13px] font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--surface)]',
                'hover:underline underline-offset-4',
                !popover && active && 'ring-2 ring-[var(--title)] ring-offset-2 ring-offset-[var(--background)]',
              )}
            >
              <PlatformIcon platform={p} />
              <span>{p.label}</span>
              {!popover && <Check className={cn('size-3.5 shrink-0', !active && 'invisible')} aria-hidden="true" />}
            </button>
          );
          if (!popover) return trigger;
          return (
            <Popover.Root key={p.id}>
              <Popover.Trigger asChild>{trigger}</Popover.Trigger>
              <Popover.Portal>
                <Popover.Content side="top" align="start" sideOffset={8} collisionPadding={12}
                  aria-label={"Conectar " + p.label}
                  className="z-[75] max-h-[var(--radix-popover-content-available-height)] w-[min(34rem,calc(100vw-1.5rem))] overflow-y-auto overscroll-contain rounded-[var(--radius-card)] border border-[var(--border-strong)] bg-[var(--surface)] p-4 text-[var(--text)] shadow-[var(--shadow-modal)]">
                  <Popover.Close aria-label="Fechar instruções" className="float-right ml-2 grid size-9 place-items-center rounded-md hover:bg-[var(--surface-muted)]"><X size={18} /></Popover.Close>
                  {instructions}
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          );
        })}
      </div>

      {!popover && <div className="border-t border-[var(--border)] pt-4">{instructions}</div>}
    </div>
  );
}
