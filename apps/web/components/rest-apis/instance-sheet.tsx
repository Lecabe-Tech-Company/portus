'use client';

import Link from 'next/link';
import { useState } from 'react';
import { KeyRound, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Offcanvas, OffcanvasBody, OffcanvasContent, OffcanvasDescription, OffcanvasHeader, OffcanvasTitle } from '@/components/ui/offcanvas';
import { Skeleton } from '@/components/ui/skeleton';
import { api, errorMessage } from '@/lib/api';
import { useApi } from '@/lib/hooks';
import type { RestServiceSummary } from '@/lib/types';
import { cn } from '@/lib/utils';
import { authState, plural, type ApiGroup, type ApiInstance } from './model';

const TITLE = 'mt-6 mb-1 text-[14px] leading-5 text-[var(--title)]';

const AUTH_TEXT: Record<string, string> = {
  none: 'Nenhum token configurado. Os endpoints usam só os cabeçalhos.',
  bearer_token: 'Um token fixo vai no cabeçalho de cada chamada. Fica criptografado.',
  oauth2_client_credentials: 'O Plugway busca o token no provedor (OAuth) e renova sozinho.',
  oauth2_authorization_code: 'Login no provedor (OAuth). O Plugway renova o acesso sozinho.',
  custom_token: 'O Plugway chama o endereço de login da API, guarda o token e renova sozinho.',
};

function RemoveInstance({ group, instance, onRemoved }: { group: ApiGroup; instance: ApiInstance; onRemoved: () => void }) {
  const [asking, setAsking] = useState(false);
  const [removing, setRemoving] = useState(false);
  // Uma instância sempre leva os endpoints junto; a API criada à mão pode deixá-los como avulsos.
  const fromModel = group.kind === 'definition';
  const [withEndpoints, setWithEndpoints] = useState(fromModel);
  const count = instance.endpoints.length;
  const noun = fromModel ? 'instância' : 'API';
  const name = fromModel ? instance.label : group.name;

  async function remove() {
    setRemoving(true);
    try {
      await api.del(`/rest-services/${instance.id}${withEndpoints ? '?deleteEndpoints=true' : ''}`);
      toast.success(`${name}: ${noun} excluída.`);
      onRemoved();
    } catch (error) {
      toast.error(errorMessage(error));
      setRemoving(false);
    }
  }

  if (!asking) {
    return (
      <>
        <p>{fromModel ? 'Apaga o endereço, as credenciais e os endpoints desta instância. A API e as outras instâncias ficam.' : 'Apaga o endereço e as credenciais desta API.'}</p>
        <Button variant="destructive-outline" className="mt-3" onClick={() => setAsking(true)}><Trash2 aria-hidden="true" /> Excluir {noun}</Button>
      </>
    );
  }
  return (
    <div role="group" aria-label={`Confirmar a exclusão de ${name}`}>
      <p>{withEndpoints
        ? `Os agentes deixam de chamar ${plural(count, 'endpoint', 'endpoints')} na próxima tentativa. Não dá para desfazer.`
        : `Os ${plural(count, 'endpoint fica', 'endpoints ficam')} sem API e sem as credenciais dela.`}</p>
      {!fromModel && count > 0 && (
        <label className="mt-3 flex items-center gap-2 text-[var(--title)]">
          <Checkbox checked={withEndpoints} onCheckedChange={(value) => setWithEndpoints(value === true)} /> Excluir também {plural(count, 'endpoint', 'endpoints')}
        </label>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" disabled={removing} onClick={() => setAsking(false)}>Cancelar</Button>
        <Button autoFocus variant="destructive" loading={removing} onClick={remove}>Excluir {name}</Button>
      </div>
    </div>
  );
}

/** Uma instância por dentro: endereço, credenciais, cabeçalhos e remoção. */
export function InstanceSheet({ group, instance, calls, onEdit, onClose, onRemoved }: {
  group: ApiGroup;
  instance: ApiInstance | null;
  calls: number;
  onEdit: (service: RestServiceSummary) => void;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const service = instance?.service ?? null;
  // A lista não traz os cabeçalhos salvos; o detalhe traz só os nomes, nunca os valores.
  const detail = useApi<RestServiceSummary>(service && group.kind === 'definition' ? `/rest-services/${service.id}` : null);
  const headers = detail.data?.instanceHeaders?.filter((header) => header.valueSet).map((header) => header.name) ?? [];
  const state = authState(service);

  return (
    <Offcanvas open={Boolean(service)} onOpenChange={(open) => !open && onClose()}>
      {instance && service && (
        <OffcanvasContent>
          <OffcanvasHeader>
            <OffcanvasTitle className="text-[20px] leading-7 [overflow-wrap:anywhere]">{service.name}</OffcanvasTitle>
            <OffcanvasDescription>{calls ? `${plural(calls, 'chamada', 'chamadas')} em 7 dias.` : 'Nenhuma chamada em 7 dias.'} {service.description}</OffcanvasDescription>
          </OffcanvasHeader>
          <OffcanvasBody className="text-[13px] leading-5 text-[var(--text)]">
            <h3 className={cn(TITLE, 'mt-0')}>Endereço</h3>
            <p className="font-mono text-[12px] text-[var(--title)] [overflow-wrap:anywhere]">{service.baseUrl ?? 'Cada endpoint tem o próprio endereço.'}</p>

            <h3 className={TITLE}>Credenciais</h3>
            {state && <StatusBadge tone={state.tone} label={state.label} />}
            <p>{AUTH_TEXT[service.auth?.type ?? 'none']}</p>
            {service.auth?.lastError && <p className="mt-1 text-[var(--danger)] [overflow-wrap:anywhere]">{service.auth.lastError}</p>}

            {group.kind === 'definition' && (
              <>
                <h3 className={TITLE}>Cabeçalhos desta instância</h3>
                {detail.loading ? <Skeleton className="h-5 w-48" /> : (
                  <p>{headers.length ? `${headers.join(', ')}. ${headers.length > 1 ? 'Vão' : 'Vai'} em toda chamada e também quando o Plugway busca o token.` : 'Nenhum. Use para chaves e dados que toda chamada precisa levar.'}</p>
                )}
              </>
            )}

            <div className="mt-6 flex flex-wrap gap-2">
              <Button variant="outline" asChild><Link href={`/endpoints/services/${service.id}/auth`}><KeyRound aria-hidden="true" /> Credenciais</Link></Button>
              <Button variant="secondary" onClick={() => onEdit(service)}><Pencil aria-hidden="true" /> Editar dados</Button>
              <Button variant="secondary" asChild><Link href={`/endpoints/new?serviceId=${service.id}`}><Plus aria-hidden="true" /> Novo endpoint</Link></Button>
            </div>

            <h3 className={cn(TITLE, 'mt-8')}>Excluir</h3>
            <RemoveInstance key={service.id} group={group} instance={instance} onRemoved={onRemoved} />
          </OffcanvasBody>
        </OffcanvasContent>
      )}
    </Offcanvas>
  );
}
