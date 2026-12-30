'use client';

import { useEffect, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { Check, ExternalLink, Terminal } from 'lucide-react';
import { CopyLine } from '@/components/copy-line';
import { CodeBlock } from '@/components/copy-button';
import { Button } from '@/components/ui/button';
import { Segment } from '@/components/ui/segment';
import { PLATFORMS, SCOPES, type Platform, type PlatformId, type Scope } from '@/lib/platforms';
import { cn } from '@/lib/utils';

const PUBLIC_ENDPOINT = 'https://plugway.lecabe.com.br/mcp';

/** O endereço certo depende de onde o Plugway está aberto; antes de montar, vale o público. */
function useEndpoint() {
  const [url, setUrl] = useState(PUBLIC_ENDPOINT);
  useEffect(() => setUrl(`${window.location.origin}/mcp`), []);
  return url;
}

function PlatformLogo({ logo }: Pick<Platform, 'logo'>) {
  if (!logo) return <span aria-hidden="true" className="grid size-6 place-items-center rounded-md bg-[var(--surface-muted)]"><Terminal className="size-3.5" /></span>;
  return (
    <span aria-hidden="true" className="grid size-6 shrink-0 place-items-center overflow-hidden rounded-md" style={{ background: logo.background }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logo.src} alt="" style={{ width: logo.size, height: logo.size }} className="object-contain" />
    </span>
  );
}

function PlatformGuide({ platform, token, connected }: { platform: Platform; token?: string; connected?: boolean }) {
  const [scope, setScope] = useState<Scope>('user');
  const url = useEndpoint();
  const { link, manual, code } = platform.guide({ url, token, scope });
  return (
    <div className="grid gap-3 text-[13px] leading-5">
      <div>
        <h3 className="text-[15px] font-semibold leading-6 text-[var(--title)]">{connected ? `${platform.name} já está conectado` : platform.name === 'Outro' ? 'Outro agente' : `Conectar o ${platform.name}`}</h3>
        {link && <p className="text-[var(--muted)]">{link.text}</p>}
      </div>
      {link && (
        <Button asChild size="lg">
          <a href={link.href} {...(link.href.startsWith('https') && { target: '_blank', rel: 'noopener noreferrer' })}>{link.label} <ExternalLink aria-hidden="true" /></a>
        </Button>
      )}
      {platform.id === 'claude-code' && (
        <div className="grid justify-items-start gap-1">
          <Segment label="Escopo da instalação" value={scope} onChange={setScope} options={(Object.keys(SCOPES) as Scope[]).map((value) => ({ value, label: SCOPES[value].label }))} />
          <p className="text-[12px] text-[var(--muted)]">{SCOPES[scope].hint}</p>
        </div>
      )}
      <p className="text-[var(--muted)]">{manual}</p>
      {code.includes('\n') ? <CodeBlock code={code} /> : <CopyLine value={code} label="Copiar" />}
      {platform.id === 'claude-code' && scope === 'project' && token && (
        <>
          <p className="text-[var(--muted)]">Antes de abrir o Claude Code, defina a variável. No macOS e no Linux:</p>
          <CopyLine value={`export PLUGWAY_TOKEN=${token}`} label="Copiar para macOS e Linux" />
          <p className="text-[var(--muted)]">No PowerShell:</p>
          <CopyLine value={`$env:PLUGWAY_TOKEN = "${token}"`} label="Copiar para PowerShell" />
        </>
      )}
    </div>
  );
}

const PILL = 'inline-flex h-8 items-center gap-2 rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] pl-1 pr-3 text-[13px] font-[475] text-[var(--title)] hover:bg-[var(--surface-hover)] aria-expanded:border-[var(--title)] aria-pressed:border-[var(--title)] max-lg:h-10 max-lg:pl-2 lg:max-[1400px]:gap-1.5 lg:max-[1400px]:pr-2';

/**
 * Um botão por agente. Com `popover`, as instruções abrem sobre o botão; sem ele, ficam logo abaixo.
 * `connected` marca quem já usa o Plugway.
 */
export function PlatformConnect({ token, popover = false, initial = 'claude', connected, className }: {
  token?: string;
  popover?: boolean;
  initial?: PlatformId;
  connected?: ReadonlySet<PlatformId>;
  className?: string;
}) {
  const [selected, setSelected] = useState<PlatformId>(initial);
  const current = PLATFORMS.find(({ id }) => id === selected) ?? PLATFORMS[0];

  return (
    <div className={cn('grid gap-4', className)}>
      <div className="flex flex-wrap gap-2 lg:max-[1400px]:gap-1.5" role="group" aria-label="Agentes">
        {PLATFORMS.map((platform) => {
          const done = connected?.has(platform.id);
          const button = (
            <button key={platform.id} type="button" className={PILL} {...(!popover && { 'aria-pressed': platform.id === selected, onClick: () => setSelected(platform.id) })}>
              <PlatformLogo logo={platform.logo} />
              {platform.name}
              {done && <Check className="size-4 text-[var(--positive)]" role="img" aria-label="já conectado" />}
            </button>
          );
          if (!popover) return button;
          return (
            <Popover.Root key={platform.id}>
              <Popover.Trigger asChild>{button}</Popover.Trigger>
              <Popover.Portal>
                <Popover.Content align="start" sideOffset={8} collisionPadding={12} aria-label={`Conectar ${platform.name}`}
                  className="z-[70] max-h-[var(--radix-popover-content-available-height)] w-[min(420px,calc(100vw-24px))] overflow-y-auto overscroll-contain rounded-[var(--radius-card)] border border-[var(--border-field)] bg-[var(--surface)] p-4 shadow-[var(--shadow-modal)] outline-none motion-safe:animate-[dialog-in_180ms_cubic-bezier(.2,.8,.2,1)]">
                  <PlatformGuide platform={platform} token={token} connected={done} />
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          );
        })}
      </div>
      {!popover && <div className="border-t border-[var(--border)] pt-4"><PlatformGuide key={current.id} platform={current} token={token} /></div>}
    </div>
  );
}
