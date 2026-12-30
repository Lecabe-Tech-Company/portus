import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import type { RestServiceSummary } from '@/lib/types';
import { FIELD, SELECT, type EndpointDraft, type PatchDraft } from './draft';

function Toggle({ id, title, text, checked, onChange }: { id: string; title: string; text: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4 border-t border-[var(--border)] py-3">
      <div className="min-w-0"><strong id={id} className="block text-[14px] leading-5 text-[var(--title)]">{title}</strong><p id={`${id}-text`} className="text-[13px] leading-5 text-[var(--muted)]">{text}</p></div>
      <Switch checked={checked} onCheckedChange={onChange} aria-labelledby={id} aria-describedby={`${id}-text`} />
    </div>
  );
}

/** Quem é o endpoint, de qual API faz parte e como ele se comporta. */
export function GeneralTab({ draft, patch, errors, services, onName, onSlug, onNewApi }: {
  draft: EndpointDraft;
  patch: PatchDraft;
  errors: Record<string, string>;
  services: RestServiceSummary[];
  onName: (name: string) => void;
  onSlug: (slug: string) => void;
  onNewApi: () => void;
}) {
  return (
    <div className="grid items-start gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="grid gap-4">
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <FormField id="ep-name" label="Nome" required error={errors.name}>
            <Input className={FIELD} placeholder="Consultar pedido" value={draft.name} onChange={(event) => onName(event.target.value)} />
          </FormField>
          <FormField id="ep-slug" label="Identificador" required hint="Letras minúsculas, números ou hífen." error={errors.slug}>
            <Input className={`${FIELD} font-mono`} placeholder="consultar-pedido" value={draft.slug} onChange={(event) => onSlug(event.target.value.toLowerCase())} />
          </FormField>
        </div>
        <FormField id="ep-desc" label="Para que serve" optional hint="O agente lê este texto para decidir quando chamar." error={errors.description}>
          <Textarea rows={3} placeholder="Busca um pedido pelo número e mostra os itens e o status." value={draft.description} onChange={(event) => patch({ description: event.target.value })} />
        </FormField>
        <FormField id="ep-service" label="API" optional hint="O endpoint pode usar a autenticação da API." error={errors.serviceId}
          aside={<Button type="button" variant="link" size="sm" className="px-0" onClick={onNewApi}><Plus aria-hidden="true" /> Nova API</Button>}>
          {(control) => (
            <SearchSelect {...control} className={SELECT} value={draft.serviceId} onValueChange={(serviceId) => patch({ serviceId })}>
              <option value="">Sem API</option>
              {services.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
            </SearchSelect>
          )}
        </FormField>
      </div>
      <div>
        <Toggle id="ep-enabled" title="Ativo" text="Os agentes com acesso podem chamar." checked={draft.enabled} onChange={(enabled) => patch({ enabled })} />
        <Toggle id="ep-policy" title="Entregar o corpo da resposta" text="Vale para chamadas com credenciais: o agente recebe o corpo com os segredos mascarados. Desligado, recebe só o status. Trocar o endereço desliga de novo."
          checked={draft.responsePolicy === 'redacted_body'} onChange={(on) => patch({ responsePolicy: on ? 'redacted_body' : 'metadata_only' })} />
        <FormField id="ep-timeout" label="Tempo máximo, em segundos" className="border-t border-[var(--border)] pt-3" hint="De 1 a 60, contando o que roda antes." error={errors.timeoutMs}>
          <Input type="number" min={1} max={60} step="any" className={`${FIELD} max-w-32`} value={draft.timeoutSeconds} onChange={(event) => patch({ timeoutSeconds: event.target.value })} />
        </FormField>
      </div>
    </div>
  );
}
