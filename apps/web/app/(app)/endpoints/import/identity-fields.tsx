import { ChevronRight } from 'lucide-react';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { Textarea } from '@/components/ui/textarea';
import type { ApiIdentity } from './use-import-preview';

/** Nome e endereço da API; identificador e descrição ficam recolhidos porque já chegam prontos. */
export function IdentityFields({ identity, servers, onChange }: { identity: ApiIdentity; servers: string[]; onChange: (patch: Partial<ApiIdentity>) => void }) {
  return (
    <section aria-label="Dados da API" className="grid content-start items-start gap-4 lg:rounded-[var(--radius-tile)] lg:bg-[var(--tile)] lg:p-4">
      <FormField id="api-name" label="Nome da API" required>
        <Input className="max-lg:h-10" maxLength={80} value={identity.name} onChange={(event) => onChange({ name: event.target.value })} />
      </FormField>
      <FormField id="api-url" label="Endereço sugerido" hint="Cada instância pode usar o próprio.">
        <Input type="url" className="font-mono max-lg:h-10" placeholder="https://api.empresa.com/v1" value={identity.baseUrl} onChange={(event) => onChange({ baseUrl: event.target.value })} />
      </FormField>
      {servers.length > 1 && (
        <FormField id="api-server" label="Endereços da documentação">
          <SearchSelect className="w-full" value={identity.baseUrl} onValueChange={(baseUrl) => onChange({ baseUrl })}>
            {servers.map((server) => <option key={server} value={server}>{server}</option>)}
          </SearchSelect>
        </FormField>
      )}
      <details className="group">
        <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1 rounded-[var(--radius-control)] text-[13px] font-[475] text-[var(--accent-strong)] max-lg:min-h-10">
          <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden="true" /> Identificador e descrição
        </summary>
        <div className="mt-2 grid gap-4">
          <FormField id="api-slug" label="Identificador" required hint="De 2 a 40 letras minúsculas, números ou hífen.">
            <Input className="font-mono max-lg:h-10" maxLength={40} value={identity.slug} onChange={(event) => onChange({ slug: event.target.value.toLowerCase() })} />
          </FormField>
          <FormField id="api-description" label="Descrição" optional>
            <Textarea rows={3} maxLength={2000} value={identity.description} onChange={(event) => onChange({ description: event.target.value })} />
          </FormField>
        </div>
      </details>
    </section>
  );
}
