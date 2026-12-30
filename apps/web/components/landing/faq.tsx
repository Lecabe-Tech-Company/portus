import { Plus } from 'lucide-react';

const FAQ = [
  ['Como o agente encontra ferramentas e skills?', 'list_mcp_tools mostra os MCPs e tools liberados para a conexão, com busca e detalhe sob demanda. call_mcp_tool executa a ferramenta escolhida. Para skills, o agente busca instruções e baixa os arquivos da revisão quando precisa. Assim, descobre o que precisa na hora, sem carregar centenas de schemas no contexto.'],
  ['Que tipos de MCP posso instalar?', 'Pacotes npm (npx) e PyPI (uvx) do catálogo, inclusive os publicados a partir de repositórios do GitHub, e MCPs remotos por HTTP ou SSE com headers ou OAuth.'],
  ['Como funciona o OAuth de MCPs de terceiros?', 'O Plugway é o cliente OAuth: descobre o servidor de autorização, registra o client (DCR) ou usa o client do seu app, faz o fluxo com PKCE e guarda os tokens cifrados, renovando sozinho. Você só clica em Autorizar.'],
  ['Meus segredos ficam seguros?', 'O token de acesso é exibido uma vez na criação. Os campos secretos de uma instalação ficam mascarados depois de salvos. Pacotes rodam isolados em nsjail, sem acesso à rede interna.'],
  ['Quais clientes funcionam?', 'Qualquer cliente MCP com Streamable HTTP: Claude Code, Claude, Cursor, VS Code, Codex e outros. Para clientes só-stdio, use a ponte mcp-remote.'],
  ['Vocês guardam o conteúdo das chamadas?', 'O histórico mantém por 30 dias o nome da ferramenta, status, duração, volume e mensagens de erro. Os corpos completos das chamadas ficam fora do histórico.'],
];

export function Faq() {
  return (
    <div className="divide-y divide-[var(--border-field)] border-y border-[var(--border-field)]">
      {FAQ.map(([question, answer]) => (
        <details key={question} className="group">
          <summary className="flex min-h-14 list-none items-center justify-between gap-4 py-4 text-[16px] font-semibold text-[var(--title)] [&::-webkit-details-marker]:hidden">
            {question}
            <Plus className="size-5 shrink-0 text-[var(--accent-strong)] transition-transform duration-200 group-open:rotate-45" aria-hidden="true" />
          </summary>
          <p className="max-w-[68ch] pb-6 text-[15px] leading-6">{answer}</p>
        </details>
      ))}
    </div>
  );
}
