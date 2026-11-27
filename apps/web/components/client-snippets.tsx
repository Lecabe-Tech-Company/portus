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

function snippet(client: ClientId, url: string, token?: string) {
  const t = token ?? 'plw_SEU_TOKEN';
  switch (client) {
    case 'claude-code':
      // Uma linha só: "\" de continuação quebra no PowerShell/cmd e ao colar.
      return token
        ? `claude mcp add --transport http plugway ${url} --header "Authorization: Bearer ${t}"`
        : `claude mcp add --transport http plugway ${url}`;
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
      <CodeBlock code={snippet(client, url, token)} />
      {client === 'claude-code' && !token && (
        <p className="mt-2 text-[12px] text-[var(--muted)]">
          Depois rode <code>/mcp</code> no Claude Code e autorize no navegador (OAuth).
        </p>
      )}
    </div>
  );
}
