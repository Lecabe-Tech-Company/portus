'use client';

import { useState } from 'react';
import { ConnectorChoice, fullScope, type ConnectorMode } from '@/components/consent/connector-choice';
import type { ConsentRequest } from '@/components/consent/use-consent-request';
import { ErrorState } from '@/components/empty-state';
import { Setting } from '@/components/settings/section';
import { SkillPicker } from '@/components/skill-picker';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';

const ADMIN_LABEL = 'Administração do Plugway via MCP';

function skillSummary(selected: number, total: number) {
  if (!total) return 'Você ainda não publicou skills.';
  if (!selected) return `Nenhuma das ${total} liberada.`;
  return `${selected} de ${total} ${selected === 1 ? 'liberada' : 'liberadas'}.`;
}

/** O que liberar e a resposta. Skills e administração começam desligadas: a pessoa liga o que quiser. */
export function ConsentForm({ request, error, sending, onDecide }: {
  request: ConsentRequest;
  error: string | null;
  sending: 'approve' | 'deny' | null;
  onDecide: (kind: 'approve' | 'deny', body?: object) => void;
}) {
  const skills = request.skills ?? [];
  const [mode, setMode] = useState<ConnectorMode>('all');
  const [picked, setPicked] = useState(() => fullScope(request.installations));
  const [skillIds, setSkillIds] = useState<string[]>([]);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [allowAdminTools, setAllowAdminTools] = useState(false);
  const [name, setName] = useState(request.clientName);
  const scope = mode === 'all' ? fullScope(request.installations) : picked;
  const empty = !Object.keys(scope).length && !skillIds.length && !allowAdminTools;

  function approve() {
    const installations = Object.entries(scope).map(([installationId, entry]) => ({ installationId, ...entry }));
    onDecide('approve', { installations, skillIds, name: name.trim() || undefined, ...(request.canGrantAdminTools ? { allowAdminTools } : {}) });
  }

  return (
    <div className="mt-6 [@media(max-height:760px)]:mt-4">
      <ConnectorChoice items={request.installations} mode={mode} onModeChange={setMode} scope={picked} onScopeChange={setPicked} />

      <div className="mt-4 grid items-start gap-x-8 border-b border-[var(--border)] sm:mt-6 sm:grid-cols-2 [&>div]:py-4">
        <Setting title="Skills" description={skillSummary(skillIds.length, skills.length)}
          action={skills.length > 0 && <Button type="button" variant="outline" aria-expanded={skillsOpen} onClick={() => setSkillsOpen(!skillsOpen)} className="pointer-coarse:h-10">{skillsOpen ? 'Fechar skills' : 'Escolher skills'}</Button>} />
        <FormField id="cname" label="Nome desta conexão" className="h-full gap-1 border-t border-[var(--border)]">
          <Input className="h-10" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        {skillsOpen && (
          <div className="flex h-[420px] flex-col border-t border-[var(--border)] motion-safe:animate-[fade-in_160ms_ease-out] sm:col-span-2">
            <SkillPicker items={skills} selected={skillIds} onChange={setSkillIds} />
          </div>
        )}
        {request.canGrantAdminTools && (
          <div className="sm:col-span-2 sm:py-0! [&>div]:py-4">
            <Setting title={ADMIN_LABEL} description="Deixa o agente publicar conectores no catálogo, cadastrar conectores e importar APIs por URL."
              action={<Switch aria-label={ADMIN_LABEL} checked={allowAdminTools} onCheckedChange={setAllowAdminTools} />} />
          </div>
        )}
      </div>

      {error && <ErrorState message={error} className="mt-4" />}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <p className="flex-[1_1_20rem] text-[13px] leading-5 text-[var(--muted)]">
          {empty && <strong role="status" className="block font-semibold text-[var(--warning)]">Nada liberado: o agente conecta, mas não encontra nenhuma ferramenta.</strong>}
          Depois você volta para <strong className="font-semibold text-[var(--title)] [overflow-wrap:anywhere]">{request.redirectHost}</strong>. Não reconhece esse endereço? Negue. Para tirar o acesso, vá em Conexões.
        </p>
        <div className="flex gap-2 max-sm:w-full">
          <Button variant="outline" size="lg" onClick={() => onDecide('deny')} loading={sending === 'deny'} disabled={Boolean(sending)}>Negar</Button>
          <Button size="lg" onClick={approve} loading={sending === 'approve'} disabled={Boolean(sending)} className="min-w-44 max-sm:flex-1">Autorizar</Button>
        </div>
      </div>
    </div>
  );
}
