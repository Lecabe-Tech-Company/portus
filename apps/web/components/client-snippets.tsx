'use client';

import { useEffect, useState } from 'react';
import { CodeBlock } from '@/components/copy-button';
import { cn } from '@/lib/utils';

export const CLIENTS = ['claude-code', 'claude', 'cursor', 'vscode', 'codex', 'other'] as const;
export type ClientId = (typeof CLIENTS)[number];

const LABEL: Record<ClientId, string> = {
  'claude-code': 'Claude Code',
  claude: 'Claude (app/web)',
  cursor: 'Cursor',
  vscode: 'VS Code',
  codex: 'Codex',
  other: 'Outro cliente',
};

export function mcpEndpoint() {
  if (typeof window === 'undefined') return 'https://plugway.lecabe.com.br/mcp';
  return `${window.location.origin}/mcp`;
}

export const SCOPES = ['local', 'user', 'project'] as const;
export type Scope = (typeof SCOPES)[number];

const SCOPE_INFO: Record<Scope, { label: string; hint: string }> = {
  local: { label: 'Local', hint: 'Padrão. Só você, só no projeto atual (fica em ~/.claude.json).' },
  user: { label: 'Usuário', hint: 'Só você, em todos os projetos desta máquina.' },
  project: {
    label: 'Projeto',
    hint: 'Todo o time: grava .mcp.json na raiz do repositório. O token não vai no arquivo: cada pessoa define PLUGWAY_TOKEN no ambiente.',
  },
};

function claudeCode(url: string, scope: Scope, token?: string) {
  // Uma linha só: "\" de continuação quebra no PowerShell/cmd e ao colar.
  const base = `claude mcp add --transport http --scope ${scope} plugway ${url}`;
  if (!token) return base;
  // Em .mcp.json (versionado) o token nunca entra: o Claude Code expande ${PLUGWAY_TOKEN}.
  // Aspas simples impedem o shell (bash/zsh/PowerShell) de expandir antes.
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
      return `Configurações → Conectores → Adicionar conector personalizado\n\nNome: Plugway\nURL:  ${url}\n\nO Claude abre o Plugway para você escolher quais MCPs liberar (OAuth).`;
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

const FILE_HINT: Partial<Record<ClientId, string>> = {
  cursor: '~/.cursor/mcp.json',
  vscode: '.vscode/mcp.json',
};

/** "Um comando, todo cliente": instruções de conexão por cliente. */
export function ClientSnippets({ token, initial = 'claude-code', className }: { token?: string; initial?: ClientId; className?: string }) {
  const [client, setClient] = useState<ClientId>(initial);
  const [scope, setScope] = useState<Scope>('local');
  const [url, setUrl] = useState('https://plugway.lecabe.com.br/mcp');
  useEffect(() => setUrl(mcpEndpoint()), []);
  return (
    <div className={className}>
      <div role="tablist" aria-label="Cliente MCP" className="mb-3 flex flex-wrap gap-1.5">
        {CLIENTS.map((c) => (
          <button
            key={c}
            type="button"
            role="tab"
            aria-selected={client === c}
            onClick={() => setClient(c)}
            className={cn(
              'h-8 rounded-full border px-3 text-[12.5px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]',
              client === c
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                : 'border-[var(--border)] bg-white text-[var(--text)] hover:bg-[var(--surface-muted)]',
            )}
          >
            {LABEL[c]}
          </button>
        ))}
      </div>
      {FILE_HINT[client] && <p className="mb-2 text-[12px] text-[var(--muted)]">Arquivo: <code>{FILE_HINT[client]}</code></p>}
      {client === 'claude-code' && (
        <div className="mb-2">
          <div role="radiogroup" aria-label="Escopo da instalação" className="inline-flex rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface-muted)] p-0.5">
            {SCOPES.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={scope === s}
                onClick={() => setScope(s)}
                className={cn(
                  'h-7 rounded-[calc(var(--radius-control)-2px)] px-3 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--focus-ring)]',
                  scope === s ? 'bg-white text-[var(--title)] shadow-[0_0_0_1px_var(--border)]' : 'text-[var(--muted)] hover:text-[var(--text)]',
                )}
              >
                {SCOPE_INFO[s].label}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[12px] text-[var(--muted)]">{SCOPE_INFO[scope].hint}</p>
        </div>
      )}
      <CodeBlock code={snippet(client, url, token, scope)} />
      {client === 'claude-code' && token && scope === 'project' && (
        <div className="mt-2 grid gap-1.5">
          <p className="text-[12px] text-[var(--muted)]">Defina a variável antes de abrir o Claude Code:</p>
          <CodeBlock code={`export PLUGWAY_TOKEN=${token}`} />
          <p className="text-[12px] text-[var(--muted)]">PowerShell:</p>
          <CodeBlock code={`$env:PLUGWAY_TOKEN = "${token}"`} />
        </div>
      )}
      {client === 'claude-code' && !token && (
        <p className="mt-2 text-[12px] text-[var(--muted)]">
          Depois rode <code>/mcp</code> no Claude Code e autorize no navegador (OAuth).
        </p>
      )}
    </div>
  );
}
