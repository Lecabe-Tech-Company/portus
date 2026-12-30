/** Agentes que se conectam ao Plugway, com o link que abre cada um e o caminho manual. */
export const PLATFORM_IDS = ['claude', 'claude-code', 'codex', 'cursor', 'vscode', 'kiro', 'trae', 'opencode', 'other'] as const;
export type PlatformId = (typeof PLATFORM_IDS)[number];

export const SCOPES = {
  local: { label: 'Local', hint: 'Só você, no projeto atual.' },
  user: { label: 'Usuário', hint: 'Só você, em todos os projetos deste computador.' },
  project: { label: 'Projeto', hint: 'Todo o time: grava .mcp.json na raiz do repositório.' },
} as const;
export type Scope = keyof typeof SCOPES;

export interface ConnectRequest {
  url: string;
  /** Sem token, quem conecta autoriza no navegador. O token nunca entra em link que abre conversa. */
  token?: string;
  scope: Scope;
}

export interface ConnectGuide {
  /** O que acontece ao abrir pelo link. */
  link?: { href: string; label: string; text: string };
  /** O caminho para quem não consegue abrir pelo link. */
  manual: string;
  code: string;
}

export interface Platform {
  id: PlatformId;
  name: string;
  logo?: { src: string; background: string; size: number };
  /** Nome com que o agente se apresenta ao pedir acesso. */
  client?: RegExp;
  guide: (request: ConnectRequest) => ConnectGuide;
}

const json = (value: unknown) => JSON.stringify(value, null, 2);
const compact = (value: unknown) => encodeURIComponent(JSON.stringify(value));
// btoa existe no navegador e no Node: o endereço sai igual nos dois lados.
const base64 = (value: unknown) => encodeURIComponent(btoa(JSON.stringify(value)));

const server = ({ url, token }: ConnectRequest) => ({ url, ...(token && { headers: { Authorization: `Bearer ${token}` } }) });
const opened = (name: string) => `O ${name} abre com a instalação preenchida. Confirme e autorize.`;
const pasteIn = (file: string) => `Não abriu? Cole em ${file}.`;

function claudeCommand({ url, token, scope }: ConnectRequest) {
  const base = `claude mcp add --transport http --scope ${scope} plugway ${url}`;
  if (!token) return base;
  // Arquivo do projeto vai para o repositório: leva só o nome da variável, nunca o token.
  return scope === 'project' ? `${base} --header 'Authorization: Bearer \${PLUGWAY_TOKEN}'` : `${base} --header "Authorization: Bearer ${token}"`;
}

export const PLATFORMS: readonly Platform[] = [
  {
    id: 'claude',
    name: 'Claude',
    logo: { src: '/platforms/claude.svg', background: '#FAF9F5', size: 18 },
    client: /^claude(?!.*code)/i,
    guide: ({ url }) => ({
      link: {
        href: `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Plugway&connectorUrl=${encodeURIComponent(url)}`,
        label: 'Abrir o Claude',
        text: 'O Claude abre no navegador com o conector preenchido. Confirme e autorize.',
      },
      manual: 'Não abriu? Adicione um conector personalizado com este endereço.',
      code: url,
    }),
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    logo: { src: '/platforms/claude-code.png', background: '#D97757', size: 24 },
    client: /claude.*code/i,
    guide: (request) => {
      const code = claudeCommand(request);
      return {
        link: request.token ? undefined : {
          href: `claude-cli://open?q=${encodeURIComponent(`Rode este comando para conectar o Plugway: ${code}`)}`,
          label: 'Abrir o Claude Code',
          text: 'O Claude Code abre com o pedido escrito. Envie e autorize em /mcp.',
        },
        manual: request.token ? 'Rode este comando no terminal.' : 'Não abriu? Rode este comando no terminal e autorize em /mcp.',
        code,
      };
    },
  },
  {
    id: 'codex',
    name: 'Codex',
    logo: { src: '/platforms/codex.png', background: '#000000', size: 24 },
    client: /codex/i,
    guide: ({ url, token }) => {
      const command = `codex mcp add plugway --url ${url}`;
      if (token) {
        return {
          manual: 'Cole em ~/.codex/config.toml e defina a variável no terminal.',
          code: `[mcp_servers.plugway]\nurl = "${url}"\nbearer_token_env_var = "PLUGWAY_TOKEN"\n\n# no terminal\nexport PLUGWAY_TOKEN=${token}`,
        };
      }
      return {
        link: {
          href: `codex://new?prompt=${encodeURIComponent(`Rode este comando para conectar o Plugway: ${command}`)}`,
          label: 'Abrir o Codex',
          text: 'O Codex abre com o pedido escrito. Envie e autorize no navegador.',
        },
        manual: 'Não abriu? Rode este comando no terminal.',
        code: command,
      };
    },
  },
  {
    id: 'cursor',
    name: 'Cursor',
    logo: { src: '/platforms/cursor.svg', background: '#14120B', size: 15 },
    client: /cursor/i,
    guide: (request) => ({
      link: { href: `cursor://anysphere.cursor-deeplink/mcp/install?name=plugway&config=${base64(server(request))}`, label: 'Abrir o Cursor', text: opened('Cursor') },
      manual: pasteIn('~/.cursor/mcp.json'),
      code: json({ mcpServers: { plugway: server(request) } }),
    }),
  },
  {
    id: 'vscode',
    name: 'VS Code',
    logo: { src: '/platforms/vscode.svg', background: '#FFFFFF', size: 18 },
    client: /visual studio code|vs ?code/i,
    guide: (request) => ({
      link: { href: `vscode:mcp/install?${compact({ name: 'plugway', type: 'http', ...server(request) })}`, label: 'Abrir o VS Code', text: opened('VS Code') },
      manual: pasteIn('.vscode/mcp.json'),
      code: json({ servers: { plugway: { type: 'http', ...server(request) } } }),
    }),
  },
  {
    id: 'kiro',
    name: 'Kiro',
    logo: { src: '/platforms/kiro.png', background: '#FFFFFF', size: 24 },
    client: /kiro/i,
    guide: (request) => ({
      link: request.token ? undefined : {
        href: `https://kiro.dev/launch/mcp/add?name=plugway&config=${compact({ url: request.url, disabled: false, autoApprove: [] })}`,
        label: 'Abrir o Kiro',
        text: opened('Kiro'),
      },
      manual: request.token ? 'Cole em ~/.kiro/settings/mcp.json.' : pasteIn('~/.kiro/settings/mcp.json'),
      code: json({ mcpServers: { plugway: server(request) } }),
    }),
  },
  {
    id: 'trae',
    name: 'Trae',
    logo: { src: '/platforms/trae.svg', background: '#0D0D0D', size: 16 },
    client: /trae/i,
    guide: (request) => ({
      link: request.token ? undefined : { href: `trae://trae.ai-ide/mcp-import?type=http&name=plugway&config=${base64({ url: request.url })}`, label: 'Abrir o Trae', text: opened('Trae') },
      manual: `${request.token ? 'Cole' : 'Não abriu? Cole'} isto na configuração de MCP do Trae.`,
      code: json({ mcpServers: { plugway: server(request) } }),
    }),
  },
  {
    id: 'opencode',
    name: 'OpenCode',
    logo: { src: '/platforms/opencode.png', background: '#FFFFFF', size: 22 },
    client: /opencode/i,
    guide: (request) => (request.token
      ? { manual: 'Cole em opencode.json.', code: json({ mcp: { plugway: { type: 'remote', ...server(request), enabled: true } } }) }
      : { manual: 'Rode no terminal. Depois, rode opencode mcp auth plugway para autorizar.', code: `opencode mcp add plugway --url ${request.url} --global` }),
  },
  {
    id: 'other',
    name: 'Outro',
    guide: ({ url, token = 'plw_SEU_TOKEN' }) => ({
      manual: 'Qualquer agente que fale MCP por HTTP. Sem suporte a HTTP, use o comando.',
      code: `Endereço: ${url}\nCabeçalho: Authorization: Bearer ${token}\n\nnpx -y mcp-remote ${url} --header "Authorization: Bearer ${token}"`,
    }),
  },
];
