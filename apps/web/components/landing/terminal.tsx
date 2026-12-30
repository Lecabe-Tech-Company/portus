import type { ReactNode } from 'react';

const Dim = ({ children }: { children: ReactNode }) => <span className="text-white/65">{children}</span>;
const Call = ({ children }: { children: ReactNode }) => <span className="text-[var(--copper)]">{children}</span>;
const Text = ({ children }: { children: ReactNode }) => <span className="text-[var(--lichen)]">{children}</span>;

const FOUND = [
  ['github', 'create_issue, search_code, …'],
  ['postgres', 'query, list_tables'],
  ['notion', 'search, create_page, …'],
];

/** Conversa do agente com o Plugway: descobre e depois chama. */
export function AgentTerminal() {
  return (
    <figure className="min-w-0 rounded-3xl bg-[var(--graphite)] p-4 text-[#F4F1EC] sm:p-8 [[data-theme=dark]_&]:bg-[var(--tile)]">
      <figcaption className="flex flex-wrap justify-between gap-x-4 gap-y-1 text-[13px] text-white/75">
        Exemplo de chamada pelo agente
        <span className="code-block">plugway.lecabe.com.br/mcp</span>
      </figcaption>
      <pre className="code-block mt-6 whitespace-pre-wrap leading-6 text-white/85 [overflow-wrap:anywhere]">
        <Call>list_mcp_tools</Call>(){'\n'}
        <Dim>{'{ mcps: ['}</Dim>{'\n'}
        {FOUND.map(([mcp, tools]) => (
          <span key={mcp}><Dim>{'  { '}</Dim>mcp: <Text>&quot;{mcp}&quot;</Text>, tools: [{tools}] <Dim>{'},'}</Dim>{'\n'}</span>
        ))}
        <Dim>{'] }'}</Dim>{'\n\n'}
        <Call>call_mcp_tool</Call>({'{'} mcp: <Text>&quot;github&quot;</Text>, tool: <Text>&quot;create_issue&quot;</Text>, arguments: {'{ … }'} {'}'}){'\n'}
        <Text>✓ issue #482 criada</Text> <Dim>· 412 ms</Dim>
      </pre>
    </figure>
  );
}
