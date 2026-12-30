import type { ReactNode } from 'react';
import { KeyRound, Lock, Package, ShieldCheck } from 'lucide-react';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/** Trechos de tela com dados de exemplo, desenhados com as peças do próprio painel. */
function Frame({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <figure className="rounded-3xl bg-[var(--tile)] p-4 sm:p-8">
      <figcaption className="sr-only">Exemplo de tela: {title}</figcaption>
      <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
        <p className="display text-[20px] leading-7 text-[var(--title)]">{title}</p>
        {aside}
      </div>
      {children}
    </figure>
  );
}

const rows = 'divide-y divide-[var(--border-field)] border-t border-[var(--border-field)]';

const INSTALLATION_FIELDS = [
  { name: 'GITHUB_PERSONAL_ACCESS_TOKEN', value: '••••••••••••••••ab3f', required: true },
  { name: 'GITHUB_HOST', value: 'github.com', required: false },
];

export function InstallationMockup() {
  return (
    <Frame title="GitHub" aside={<StatusBadge tone="positive" label="Saudável" />}>
      <p className="code-block pb-4 text-[var(--muted)] [overflow-wrap:anywhere]">@modelcontextprotocol/server-github@2025.4.8</p>
      <div className="grid gap-4">
        {INSTALLATION_FIELDS.map((field) => (
          <div key={field.name}>
            <p className="flex flex-wrap items-center gap-2 text-[13px] font-[475] text-[var(--title)] [overflow-wrap:anywhere]">{field.name}{field.required && <Badge variant="warning">Obrigatório</Badge>}</p>
            <p className="code-block mt-1 flex h-10 items-center overflow-hidden rounded-[var(--radius-control)] bg-[var(--surface)] px-3">{field.value}</p>
          </div>
        ))}
      </div>
      <p className="mt-4 flex justify-between border-t border-[var(--border-field)] pt-4 text-[14px]">Ferramentas descobertas <strong className="font-semibold text-[var(--title)]">26</strong></p>
    </Frame>
  );
}

const CONNECTIONS = [
  { name: 'Claude Code · notebook', connectors: ['github', 'postgres', 'sentry'], type: 'Token', used: 'há 2 min' },
  { name: 'Claude', connectors: ['notion', 'gmail'], type: 'OAuth', used: 'há 1 h' },
  { name: 'Cursor · CI', connectors: ['github'], type: 'Token', used: 'ontem' },
];

export function ConnectionsMockup() {
  return (
    <Frame title="Conexões">
      <ul className={rows}>
        {CONNECTIONS.map((connection) => (
          <li key={connection.name} className="flex items-center gap-3 py-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-[var(--radius-control)] bg-[var(--background)] text-[var(--title)]"><KeyRound className="size-4" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-[var(--title)]">{connection.name} <Badge variant="outline">{connection.type}</Badge></span>
              <span className="block text-[13px]">{connection.connectors.join(', ')}</span>
            </span>
            <span className="shrink-0 text-[13px] text-[var(--muted)]">{connection.used}</span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

const OAUTH_STEPS = [
  ['Descoberta do servidor de autorização', 'RFC 9728 · metadata'],
  ['Registro do client (DCR) ou client próprio', 'Client ID do seu app OAuth'],
  ['Você autoriza no provedor', 'PKCE · state assinado'],
  ['Tokens cifrados e renovados sozinhos', 'AES-256-GCM · refresh automático'],
];

export function OAuthMockup() {
  return (
    <Frame title="Linear" aside={<StatusBadge tone="positive" label="Conectado" />}>
      <ol className={rows}>
        {OAUTH_STEPS.map(([title, detail], index) => (
          <li key={title} className="flex gap-4 py-3">
            <span className="display w-6 shrink-0 text-[20px] leading-7 text-[var(--accent-strong)]">{index + 1}</span>
            <span>
              <span className="block text-[14px] font-semibold text-[var(--title)]">{title}</span>
              <span className="block text-[13px] text-[var(--muted)]">{detail}</span>
            </span>
          </li>
        ))}
      </ol>
    </Frame>
  );
}

const NUMBERS = [['Chamadas', '12.480'], ['Taxa de erro', '0,8%'], ['p95', '640 ms']];
const BARS = [32, 48, 41, 66, 58, 74, 88, 61, 79, 95, 70, 84];
const TOP = [
  { name: 'github', calls: '5.210 chamadas', healthy: true },
  { name: 'postgres', calls: '3.904 chamadas', healthy: true },
  { name: 'notion', calls: '1.122 chamadas', healthy: false },
];

export function ObservabilityMockup() {
  return (
    <Frame title="Uso">
      <dl className="flex flex-wrap gap-x-8 gap-y-3">
        {NUMBERS.map(([label, value]) => (
          <div key={label}><dt className="text-[13px] text-[var(--muted)]">{label}</dt><dd className="display tabular text-[24px] leading-8 text-[var(--title)]">{value}</dd></div>
        ))}
      </dl>
      <div className="my-6 flex h-28 items-end gap-1 sm:gap-2" aria-hidden="true">
        {BARS.map((height, index) => <span key={index} className={cn('flex-1 rounded-sm', height === 95 ? 'bg-[var(--accent)]' : 'bg-[var(--chart-rest)]')} style={{ height: `${height}%` }} />)}
      </div>
      <ul className={rows}>
        {TOP.map((item) => (
          <li key={item.name} className="flex flex-wrap items-center justify-between gap-x-4 py-3 text-[14px]">
            <span className="code-block flex-1 text-[var(--title)]">{item.name}</span>
            <span className="tabular text-[13px] text-[var(--muted)]">{item.calls}</span>
            <StatusBadge tone={item.healthy ? 'positive' : 'warning'} label={item.healthy ? 'Saudável' : 'Instável'} className="w-24" />
          </li>
        ))}
      </ul>
    </Frame>
  );
}

const PROTECTIONS = [
  { icon: ShieldCheck, title: 'Sandbox nsjail', text: 'Cada MCP de pacote roda isolado, com uid próprio, FS somente leitura e limites de memória, PIDs e CPU.' },
  { icon: Lock, title: 'Rede bloqueada para dentro', text: 'Os processos só saem para a internet pública. Rede interna, metadata de nuvem e o próprio Plugway ficam fora.' },
  { icon: KeyRound, title: 'Segredos cifrados', text: 'As credenciais de integração ficam cifradas com AES-256-GCM.' },
  { icon: Package, title: 'Versões fixadas e revisadas', text: 'Todo pacote do catálogo tem versão exata e passa por aprovação antes de rodar.' },
];

export function Protections() {
  return (
    <ul className="grid gap-x-8 gap-y-8 sm:grid-cols-2">
      {PROTECTIONS.map(({ icon: Icon, title, text }) => (
        <li key={title} className="border-t border-[var(--border-field)] pt-4">
          <Icon className="size-5 text-[var(--accent-strong)]" strokeWidth={1.75} aria-hidden="true" />
          <h3 className="display mt-3 text-[16px] leading-6 text-[var(--title)]">{title}</h3>
          <p className="mt-1 text-[14px] leading-5">{text}</p>
        </li>
      ))}
    </ul>
  );
}
