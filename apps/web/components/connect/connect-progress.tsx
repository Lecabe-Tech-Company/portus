'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef } from 'react';
import { Check, Circle, Loader2 } from 'lucide-react';
import { plural } from '@/components/connector/format';
import { allowedToolCount } from '@/components/connector/tool-access';
import { useConnectorAccess } from '@/components/connector/use-connector-access';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import type { InstallationDetail } from '@/lib/types';
import { cn } from '@/lib/utils';

/** Andamento da conexão, com os passos que o servidor de fato faz. */
export function ConnectProgress({ name, login, step }: { name: string; login: boolean; step: number }) {
  const steps = ['Guardar os dados com segurança', login ? 'Abrir o login do provedor' : 'Conectar e buscar as ferramentas'];
  return (
    <div role="status">
      <h2 className="text-[16px] leading-6 text-[var(--title)]">Conectando {name}</h2>
      <p className="mt-1 text-[14px]">{login ? 'Você termina o login no site do provedor e volta para cá.' : 'Leva poucos segundos. Um pacote novo pode levar até um minuto.'}</p>
      <ol className="mt-6 grid gap-2">
        {steps.map((label, index) => {
          const Icon = index < step ? Check : index === step ? Loader2 : Circle;
          return (
            <li key={label} aria-current={index === step ? 'step' : undefined} className={cn('flex min-h-8 items-center gap-3 text-[14px]', index > step ? 'text-[var(--muted)]' : 'text-[var(--title)]', index === step && 'font-semibold')}>
              <Icon className={cn('size-4 shrink-0', index < step && 'text-[var(--positive)]', index === step && 'motion-safe:animate-spin')} aria-hidden="true" />
              {label}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Conectado: mostra o que chegou e, no conector novo, quem já pode usar. */
export function ConnectDone({ inst, isNew }: { inst: InstallationDetail; isNew: boolean }) {
  const openRef = useRef<HTMLAnchorElement>(null);
  useEffect(() => openRef.current?.focus(), []);
  const builtin = inst.transport === 'builtin';
  const available = `${plural(inst.tools.length, 'ferramenta disponível', 'ferramentas disponíveis')}`;
  return (
    <div>
      <h2 role="status" className="flex items-center gap-2 text-[16px] leading-6 text-[var(--title)]">
        <Check className="size-5 shrink-0 text-[var(--positive)]" strokeWidth={2.4} aria-hidden="true" />{inst.name} {isNew ? 'conectado' : 'reconectado'}
      </h2>
      <p className="mt-1 text-[14px]">{available}{isNew ? '. Escolha quem já pode usar.' : ', com as mesmas permissões de antes.'}</p>
      {isNew && !builtin && <GrantSwitches inst={inst} />}
      <div className="mt-6 flex flex-wrap gap-2">
        <Button asChild size="lg"><Link ref={openRef} href={`/installations/${inst.id}`}>Abrir {inst.name}</Link></Button>
        {isNew && builtin && <Button asChild size="lg" variant="outline"><Link href="/credentials">Escolher conexões</Link></Button>}
      </div>
    </div>
  );
}

function GrantSwitches({ inst }: { inst: InstallationDetail }) {
  const toolNames = useMemo(() => new Set(inst.tools.map((tool) => tool.name)), [inst.tools]);
  const access = useConnectorAccess(inst.id, toolNames, false);
  if (access.loading) return <Skeleton className="mt-4 h-24" />;
  if (access.error) return <p className="mt-4 text-[13px] text-[var(--danger)]">Não foi possível carregar as conexões. Você libera depois, na aba Acesso do conector.</p>;
  if (!access.grants.length) {
    return <p className="mt-4 text-[13px] text-[var(--muted)]">Nenhum agente conectado ainda. <Link href="/credentials/new" className="font-[475] text-[var(--accent-strong)] underline-offset-4 hover:underline">Conectar um agente</Link></p>;
  }
  return (
    <>
      <h3 className="mt-6 text-[13px] font-semibold text-[var(--title)]">Quem pode usar</h3>
      <ul className="mt-1 max-w-[480px] text-[13px]">
        {access.grants.map((grant) => (
          <li key={grant.id} className="flex min-h-10 items-center justify-between gap-4 border-t border-[var(--selected)] text-[var(--title)] max-lg:min-h-12">
            <span className="min-w-0 [overflow-wrap:anywhere]">{grant.name}</span>
            <Switch aria-label={`${grant.name} pode usar ${inst.name}`} checked={allowedToolCount(grant, inst.id, toolNames) > 0} disabled={access.isSaving(grant.id)} onCheckedChange={(on) => access.setAll(grant.id, on)} />
          </li>
        ))}
      </ul>
    </>
  );
}
