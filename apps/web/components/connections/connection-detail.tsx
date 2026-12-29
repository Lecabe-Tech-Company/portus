'use client';

import { useState } from 'react';
import { KeyRound, LogIn } from 'lucide-react';
import { AdminToolsRow } from '@/components/connections/admin-tools-row';
import { brokenConnectors, concernOf, kindLabel } from '@/components/connections/connection-health';
import type { ChangeAccess } from '@/components/connections/use-access-saver';
import { ConnectorAccessList } from '@/components/connector-access-list';
import { ConfirmInPlace, DetailLines, DetailSection } from '@/components/detail-panel';
import { SkillAccessList } from '@/components/skill-access-list';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Segment } from '@/components/ui/segment';
import { useMe } from '@/lib/auth';
import { accessOf, OPEN_ENTRY, plural, withoutConnector, type PickerItem } from '@/lib/grant-access';
import { formatDate, relativeTime } from '@/lib/hooks';
import type { Grant, GrantScopeEntry, InstallationSummary } from '@/lib/types';

const shortDate = (date: string) => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' }).format(new Date(date));

/** Quem é a conexão, como anda e o que pode usar. Cada chave grava na hora. */
export function ConnectionDetail({ grant, installations, openConnector, onOpenConnector, onChange, onEdit, onRevoke }: {
  grant: Grant;
  installations: InstallationSummary[];
  openConnector: string | null;
  onOpenConnector: (id: string) => void;
  onChange: ChangeAccess;
  onEdit: () => void;
  onRevoke: () => Promise<void>;
}) {
  const Icon = grant.type === 'token' ? KeyRound : LogIn;
  const concern = concernOf(grant);
  const facts = [
    { label: 'Chamadas em 30 dias', value: (grant.calls30d ?? 0).toLocaleString('pt-BR') },
    { label: 'Último uso', value: relativeTime(grant.lastUsedAt).replace(/ minutos?$/, ' min'), title: grant.lastUsedAt ? formatDate(grant.lastUsedAt) : undefined },
    grant.revokedAt ? { label: 'Revogada em', value: shortDate(grant.revokedAt) } : { label: 'Validade', value: grant.expiresAt ? shortDate(grant.expiresAt) : 'Sem prazo' },
  ];
  return (
    <>
      <h2 className="text-[16px] leading-6 text-[var(--title)] [overflow-wrap:anywhere]">{grant.name}</h2>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[13px] text-[var(--muted)]">
        <Icon className="size-4" aria-hidden="true" /> {kindLabel(grant)} <span className="font-mono text-[12px]" title="Começo do token">{grant.tokenPrefix}…</span>
      </p>
      {concern && <StatusBadge tone={concern.tone} label={concern.long} className="mt-2 items-start whitespace-normal [&_svg]:mt-[3px]" />}
      <dl className="mt-4 flex flex-wrap justify-between gap-x-3 gap-y-3">
        {facts.map((fact) => (
          <div key={fact.label} title={fact.title}>
            <dt className="text-[12px] text-[var(--muted)]">{fact.label}</dt>
            <dd className="display tabular text-[14px] leading-6 text-[var(--title)]">{fact.value}</dd>
          </div>
        ))}
      </dl>
      {grant.revokedAt
        ? <p className="mt-6 text-[13px] leading-5">Não acessa mais nada. Fica na lista só para consulta.{grant.installations.length > 0 && ` Usava ${grant.installations.map((i) => i.name).join(', ')}.`}</p>
        : <Access grant={grant} installations={installations} openConnector={openConnector} onOpenConnector={onOpenConnector} onChange={onChange} />}
      {!grant.revokedAt && (
        <ConfirmInPlace label="Revogar" confirmLabel="Revogar de vez" onConfirm={onRevoke}
          consequence={`${grant.name} para de funcionar na próxima chamada, e não dá para desfazer. Skills já baixadas continuam nos projetos.`}>
          <Button type="button" variant="outline" onClick={onEdit}>Editar nome e validade</Button>
        </ConfirmInPlace>
      )}
    </>
  );
}

type Part = 'connectors' | 'skills';

function Access({ grant, installations, openConnector, onOpenConnector, onChange }: {
  grant: Grant;
  installations: InstallationSummary[];
  openConnector: string | null;
  onOpenConnector: (id: string) => void;
  onChange: ChangeAccess;
}) {
  const isAdmin = useMe().role === 'admin';
  const [part, setPart] = useState<Part>('connectors');
  // Religar um conector devolve o que estava escolhido nele.
  const [before, setBefore] = useState<Record<string, GrantScopeEntry>>({});
  const { scope, skillIds, allowAdminTools } = accessOf(grant);
  const broken = brokenConnectors(grant).length;

  function toggle(item: PickerItem, on: boolean) {
    if (!on) setBefore((current) => ({ ...current, [item.id]: scope[item.id] }));
    onChange(
      (access) => ({ ...access, scope: on ? { ...access.scope, [item.id]: before[item.id] ?? OPEN_ENTRY } : withoutConnector(access.scope, item.id) }),
      `${item.name}: ${on ? 'acesso liberado' : 'acesso bloqueado'}.`,
    );
  }

  return (
    <DetailSection title="O que pode usar" aside={(
      <Segment label="O que pode usar" value={part} onChange={setPart} className="lg:bg-[var(--background)]"
        options={[{ value: 'connectors', label: 'Conectores', count: grant.installations.length }, { value: 'skills', label: 'Skills', count: skillIds.length }]} />
    )}>
      <div className="mt-2 [--line:var(--selected)] lg:[--segment:var(--background)]">
        {part === 'skills' ? (
          <SkillAccessList selected={skillIds} onChange={(ids, text) => onChange((access) => ({ ...access, skillIds: ids }), text)} />
        ) : (
          <>
            {broken > 0 && <p className="mb-2 text-[13px] text-[var(--muted)]">{plural(broken, 'conector liberado não responde', 'conectores liberados não respondem')} agora.</p>}
            <ConnectorAccessList items={installations} scope={scope} onToggle={toggle} onOpen={(item) => onOpenConnector(item.id)} activeId={openConnector} />
            {isAdmin && (
              <DetailLines>
                <AdminToolsRow checked={allowAdminTools}
                  onChange={(on) => onChange((access) => ({ ...access, allowAdminTools: on }), `Administração do Plugway: ${on ? 'acesso liberado' : 'acesso bloqueado'}.`)} />
              </DetailLines>
            )}
          </>
        )}
      </div>
    </DetailSection>
  );
}
