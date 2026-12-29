import Link from 'next/link';
import { ArrowUpCircle, BookOpen, RefreshCw, Wrench } from 'lucide-react';
import { ConnectorLogo } from '@/components/connector-logo';
import { InstallationStatusBadge } from '@/components/status';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { InstallationDetail, Transport } from '@/lib/types';
import { ConnectorHero, HERO_LOGO } from './connector-hero';
import type { ConnectorFix, Diagnosis } from './diagnosis';
import { toolsLabel } from './format';

const NO_CATEGORY = 'Sem categoria';

const ORIGIN_LABEL: Record<Transport, string> = {
  http: 'servidor remoto',
  sse: 'servidor remoto',
  stdio: 'pacote que roda no Plugway',
  builtin: 'nativo do Plugway',
};

/** "Desenvolvimento, servidor remoto", ou só a origem quando o catálogo não classificou. */
export const originText = (category: string | undefined, transport: Transport) =>
  [category === NO_CATEGORY ? undefined : category, ORIGIN_LABEL[transport]].filter(Boolean).join(', ');

export const connectorAddress = (inst: InstallationDetail) =>
  inst.transport === 'builtin' ? 'APIs REST do Plugway' : (inst.template?.packageRef ?? inst.url);

export const reconnectHref = (id: string) => `/installations/new?installation=${id}`;

/** Ficha da página do conector. Com problema, a frase vira o diagnóstico e o botão resolve. */
export function ConnectorSummary({ inst, category, description, diagnosis, busy, onFix, onRetry, onGuide }: {
  inst: InstallationDetail;
  category?: string;
  description?: string;
  diagnosis: Diagnosis | null;
  busy: string | null;
  onFix: (kind: ConnectorFix) => void;
  onRetry: () => void;
  /** Presente quando o autor escreveu um guia e o conector precisa de ação (RN-OC-013). */
  onGuide?: () => void;
}) {
  const fix = diagnosis?.fix;
  const tone = diagnosis && diagnosis.tone !== 'neutral' ? diagnosis.tone : 'default';
  const showsRawError = diagnosis?.tone === 'danger' && inst.lastError && !inst.lastError.endsWith(diagnosis.text);
  return (
    <ConnectorHero
      tone={tone}
      logo={<ConnectorLogo logoUrl={inst.logoUrl ?? inst.template?.logoUrl} name={inst.name} transport={inst.transport} size="lg" className={HERO_LOGO} />}
      name={inst.name}
      facts={
        <>
          <Badge variant="highlight" className="h-5 gap-1 text-[13px] font-[475]"><Wrench className="size-3.5" aria-hidden="true" />{toolsLabel(inst.tools.length)}</Badge>
          <span className="first-letter:uppercase">{originText(category, inst.transport)}</span>
        </>
      }
      text={
        <div role={diagnosis ? 'status' : undefined}>
          <p>{diagnosis?.text ?? description ?? connectorAddress(inst)}</p>
          {showsRawError && (
            <details className="mt-1 text-[13px]">
              <summary className="w-fit font-[475]">Detalhe do erro</summary>
              <p className="code-block mt-1 whitespace-pre-wrap">{inst.lastError}</p>
            </details>
          )}
        </div>
      }
      aside={
        <>
          {/* O rótulo da lista é "Autorizar"; ao lado de um botão ele pareceria outra ação. */}
          {inst.status === 'needs_auth' ? <StatusBadge tone="warning" label="Sem acesso" /> : <InstallationStatusBadge status={inst.status} />}
          {onGuide && <Button variant="ghost" onClick={onGuide}><BookOpen /> Ver guia</Button>}
          {diagnosis?.tone === 'danger' && (
            <Button variant="ghost" onClick={onRetry} loading={busy === 'refresh'}><RefreshCw /> Tentar de novo</Button>
          )}
          {fix?.kind === 'reconnect' && <Button asChild><Link href={reconnectHref(inst.id)}>{fix.label}</Link></Button>}
          {fix && fix.kind !== 'reconnect' && <Button variant={fix.kind === 'errors' ? 'outline' : 'default'} onClick={() => onFix(fix.kind)} loading={busy === fix.kind}>{fix.label}</Button>}
        </>
      }
    />
  );
}

/** Faixa de versão nova aprovada no catálogo. */
export function NewVersionStrip({ version, busy, onUpgrade }: {
  version: NonNullable<InstallationDetail['newerVersion']>;
  busy: boolean;
  onUpgrade: () => void;
}) {
  return (
    <div className="mt-4 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-[var(--accent-soft)] py-2 pl-4 pr-2 text-[13px] text-[var(--title)]">
      <ArrowUpCircle className="size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-[1_1_17rem] [overflow-wrap:anywhere]">
        {version.official ? (
          <><strong className="font-semibold">Este conector agora é oficial</strong> e usa o app OAuth do Plugway. Depois de atualizar, você autoriza de novo.</>
        ) : (
          <><strong className="font-semibold">Há uma versão nova aprovada:</strong> <span className="font-mono">{version.packageRef ?? version.url}</span></>
        )}
      </p>
      <Button variant="outline" onClick={onUpgrade} loading={busy}>Atualizar conector</Button>
    </div>
  );
}
