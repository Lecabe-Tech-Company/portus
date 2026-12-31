'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Pencil, Play, Trash2, Zap } from 'lucide-react';
import { ErrorState } from '@/components/empty-state';
import { CopyButton } from '@/components/copy-button';
import { ResponsePolicySwitch } from '@/components/rest-endpoint/response-policy-switch';
import { StatusBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Offcanvas, OffcanvasBody, OffcanvasContent, OffcanvasDescription, OffcanvasHeader, OffcanvasTitle } from '@/components/ui/offcanvas';
import { SearchSelect } from '@/components/ui/search-select';
import { Switch } from '@/components/ui/switch';
import { api, errorMessage } from '@/lib/api';
import type { RestEndpointSummary, RestEndpointTestResult } from '@/lib/types';
import { plural } from './model';
import type { EndpointActions } from './use-endpoint-actions';
import type { EndpointUsage } from './use-rest-apis';

/** Só dá para testar com um clique o que consulta e não pede nenhum valor. */
const isOneClick = (endpoint: RestEndpointSummary) => endpoint.method === 'GET' && endpoint.urlParamsCount === 0 && !endpoint.url.includes('{');

function QuickTest({ endpoint }: { endpoint: RestEndpointSummary }) {
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<RestEndpointTestResult | null>(null);

  async function run() {
    setTesting(true);
    setError('');
    setResult(null);
    try {
      setResult(await api.post<RestEndpointTestResult>(`/rest-endpoints/${endpoint.id}/test`, {}));
    } catch (cause) {
      setError(errorMessage(cause));
    }
    setTesting(false);
  }

  return (
    <>
      <p>Faz uma chamada de verdade, só de consulta.</p>
      <Button variant="outline" loading={testing} onClick={run} className="mt-3"><Zap aria-hidden="true" /> Testar agora</Button>
      <div aria-live="polite" className="mt-3 empty:hidden">
        {error && <ErrorState message={error} />}
        {result && <StatusBadge tone={result.ok ? 'positive' : 'destructive'} label={`Respondeu ${result.status} em ${result.durationMs.toLocaleString('pt-BR')} ms`} />}
      </div>
    </>
  );
}

const TITLE = 'mt-6 mb-1 text-[14px] leading-5 text-[var(--title)]';

/** Um endpoint em uma instância: uso, estado, sanitização e atalhos para testar, editar e excluir. */
export function EndpointSheet({ endpoint, where, usage, actions, places, placeId, onPlace, onClose }: {
  endpoint: RestEndpointSummary | null;
  /** API e instância, como "Omie, Loja Centro". */
  where: string;
  usage?: EndpointUsage;
  actions: EndpointActions;
  /** Instâncias com a mesma operação. Com mais de uma, o painel deixa trocar. */
  places: { id: string; label: string }[];
  placeId?: string;
  onPlace: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <Offcanvas open={Boolean(endpoint)} onOpenChange={(open) => !open && onClose()}>
      {endpoint && (
        <OffcanvasContent>
          <OffcanvasHeader>
            <OffcanvasTitle className="text-[20px] leading-7 [overflow-wrap:anywhere]">{endpoint.name}</OffcanvasTitle>
            <OffcanvasDescription>{where}</OffcanvasDescription>
          </OffcanvasHeader>
          <OffcanvasBody className="text-[13px] leading-5 text-[var(--text)]">
            {places.length > 1 && (
              <SearchSelect aria-label="Instância" className="mb-4 w-full" value={placeId ?? ''} onValueChange={onPlace}>
                {places.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </SearchSelect>
            )}
            {endpoint.description && <p className="mb-4 [overflow-wrap:anywhere]">{endpoint.description}</p>}
            <div className="flex items-start gap-2 rounded-[var(--radius-control)] bg-[var(--tile)] p-3">
              <span className="shrink-0 font-mono text-[12px] leading-5 text-[var(--muted)]">{endpoint.method}</span>
              <code className="min-w-0 flex-1 font-mono text-[12px] leading-5 text-[var(--title)] [overflow-wrap:anywhere]">{endpoint.url}</code>
              <CopyButton value={endpoint.url} label="Copiar endereço" className="[&>span]:sr-only" />
            </div>

            <div className="mt-6 flex items-center justify-between gap-4">
              <span>
                <strong id="endpoint-enabled" className="block text-[14px] text-[var(--title)]">{endpoint.enabled ? 'Ativo' : 'Rascunho'}</strong>
                {endpoint.enabled ? 'Os agentes com acesso podem chamar.' : 'Nenhum agente vê este endpoint.'}
              </span>
              <Switch checked={endpoint.enabled} disabled={actions.busy.has(endpoint.id)} onCheckedChange={(on) => void actions.setEnabled([endpoint], on)} aria-labelledby="endpoint-enabled" />
            </div>
            <ResponsePolicySwitch id="endpoint-policy" policy={endpoint.responsePolicy} disabled={actions.busy.has(endpoint.id)} onChange={(policy) => void actions.setResponsePolicy(endpoint, policy)} className="mt-4" />

            <h3 className={TITLE}>Últimos 7 dias</h3>
            <p>{usage?.calls
              ? `${plural(usage.calls, 'chamada', 'chamadas')}, ${usage.errors ? `${usage.errors.toLocaleString('pt-BR')} com erro` : 'nenhuma com erro'}. Média de ${usage.avgMs.toLocaleString('pt-BR')} ms.`
              : 'Nenhuma chamada.'}</p>

            <h3 className={TITLE}>Testar</h3>
            {!endpoint.enabled ? <p>Ative o endpoint para testar.</p> : isOneClick(endpoint)
              ? <QuickTest key={endpoint.id} endpoint={endpoint} />
              : <p>{endpoint.method === 'GET' ? 'Este endpoint pede valores para responder.' : 'Este endpoint recebe dados no corpo da chamada.'} Preencha e teste na tela do endpoint.</p>}

            <div className="mt-8 flex flex-wrap gap-2">
              <Button asChild><Link href={`/endpoints/${endpoint.id}`}><Play aria-hidden="true" /> Abrir endpoint</Link></Button>
              <Button variant="outline" asChild><Link href={`/endpoints/${endpoint.id}/edit`}><Pencil aria-hidden="true" /> Editar</Link></Button>
              <Button variant="destructive-outline" loading={actions.busy.has(endpoint.id)}
                onClick={async () => { if (await actions.remove([endpoint], where)) onClose(); }}><Trash2 aria-hidden="true" /> Excluir</Button>
            </div>
          </OffcanvasBody>
        </OffcanvasContent>
      )}
    </Offcanvas>
  );
}
