'use client';

import { Check, Link2 } from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import { ConnectorHero, HERO_LOGO } from '@/components/connector/connector-hero';
import { originText } from '@/components/connector/connector-summary';
import { ConnectorLogo } from '@/components/connector-logo';
import { SetupGuide } from '@/components/connector-guides';
import { PageHeader } from '@/components/page-header';
import type { Template } from '@/lib/types';
import { cn } from '@/lib/utils';
import { ConnectForm } from './connect-form';
import { isLogin, targetName, targetTemplate, targetText, type ConnectMethod, type ConnectTarget } from './connect-model';
import { ConnectDone, ConnectProgress } from './connect-progress';
import { MethodList, MethodListSkeleton } from './method-list';
import { ServerAddressForm } from './server-address-form';
import { useConnect, type ConnectState } from './use-connect';

const TITLE = { url: 'Conectar por URL', catalog: 'Conectar', installed: 'Reconectar' } as const;

/** Uma tela só para conectar do catálogo, reconectar e adicionar por URL: como conectar à esquerda, o passo à direita. */
export function ConnectScreen({ target, reload }: { target: ConnectTarget; reload?: () => Promise<unknown> }) {
  const connect = useConnect(target, reload);
  const { method, methods, phase, registration, checking, values, result } = connect;
  const template = targetTemplate(target);
  const installed = target.kind === 'installed' ? target.inst : null;
  const title = target.kind === 'url' ? TITLE.url : `${TITLE[target.kind]} ${targetName(target, values)}`;
  const failing = installed && phase !== 'done' && (installed.status === 'error' || installed.status === 'needs_auth');
  const badges = badgesFor(connect);
  const back = installed ? { label: installed.name, href: `/installations/${installed.id}` } : { label: 'Conectores', href: '/installations' };
  const guideVars = { callbackUrl: registration?.callbackUrl ?? installed?.oauth?.callbackUrl, clientMetadataUrl: installed?.oauth?.clientMetadataUrl };

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex min-h-0 flex-1 flex-col">
        {/* O nome aparece na ficha; na barra fica só para leitor de tela. */}
        <PageHeader title={<span className="sr-only">{title}</span>} back={back} />
        <ConnectorHero
          tone={failing ? (installed.status === 'error' ? 'danger' : 'warning') : 'default'}
          logo={target.kind === 'url'
            ? <span aria-hidden="true" className="grid size-14 shrink-0 place-items-center rounded-xl border border-[var(--logo-line)] bg-[var(--logo-tile)] text-[#22211F]"><Link2 className="size-6" /></span>
            : <ConnectorLogo logoUrl={values.logoUrl ?? installed?.logoUrl ?? template?.logoUrl} name={targetName(target, values)} transport={installed?.transport ?? template?.transport} size="lg" className={HERO_LOGO} />}
          name={phase === 'done' ? result!.name : title}
          facts={target.kind === 'catalog' && <CatalogFacts template={target.template} />}
          text={<p>{phase === 'done' ? 'Tudo pronto para os agentes.' : targetText(target, registration)}</p>}
          aside={installed && <p className="flex items-center gap-2 text-[13px] text-[var(--positive)]"><Check className="size-4 shrink-0" aria-hidden="true" />As permissões continuam iguais</p>}
        />
        {target.kind === 'url' && phase !== 'done' && <ServerAddressForm connect={connect} />}

        <div className={cn('mt-6 grid min-h-0 content-start gap-6 lg:flex-1 lg:content-stretch lg:gap-8', phase !== 'done' && 'lg:grid-cols-[minmax(280px,2fr)_minmax(0,3fr)]')}>
          {phase !== 'done' && (
            <div className="min-h-0 max-lg:contents lg:overflow-y-auto lg:[scrollbar-width:thin]">
              <section aria-labelledby="connect-how" className="max-lg:order-1">
                <h2 id="connect-how" className="mb-2 text-[16px] leading-6 text-[var(--title)]">Como conectar</h2>
                {checking && target.kind !== 'url'
                  ? <MethodListSkeleton count={2} />
                  : <MethodList labelledBy="connect-how" methods={methods} value={method} badges={badges} disabled={phase !== 'form'} onPick={connect.pick} />}
              </section>
              {template?.setupGuide && <div className="max-lg:order-3 lg:mt-6"><SetupGuide source={template.setupGuide} vars={guideVars} /></div>}
            </div>
          )}
          <section aria-label="Passo da conexão" className="min-h-0 min-w-0 rounded-[var(--radius-tile)] bg-[var(--tile)] p-6 max-lg:order-2 max-sm:p-4 lg:max-h-full lg:self-start lg:overflow-y-auto lg:[scrollbar-width:thin]">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={phase === 'form' ? `${method}-${Boolean(connect.savedText)}` : phase === 'done' ? 'done' : 'running'} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18, ease: 'easeOut' }}>
                {phase === 'form' && <ConnectForm target={target} connect={connect} />}
                {(phase === 'saving' || phase === 'testing') && <ConnectProgress name={targetName(target, values)} login={isLogin(method)} step={phase === 'saving' ? 0 : 1} />}
                {phase === 'done' && result && <ConnectDone inst={result} isNew={!installed} />}
              </motion.div>
            </AnimatePresence>
          </section>
        </div>
      </div>
    </MotionConfig>
  );
}

function badgesFor({ finding, suggested, usual }: ConnectState): Partial<Record<ConnectMethod, string>> {
  const recommended = finding ?? (suggested !== usual ? suggested : null);
  return {
    ...(usual ? { [usual]: 'Usado hoje' } : {}),
    ...(recommended && recommended !== 'unknown' ? { [recommended]: 'Recomendado' } : {}),
  };
}

/** De onde vem o conector do catálogo. O pacote ou endereço aparece para a pessoa saber em que está confiando. */
function CatalogFacts({ template }: { template: Template }) {
  const address = template.packageRef ?? template.url;
  return (
    <>
      <span className="first-letter:uppercase">{originText(template.category, template.transport)}</span>
      {address && <span className="font-mono [overflow-wrap:anywhere]">{address}</span>}
    </>
  );
}
