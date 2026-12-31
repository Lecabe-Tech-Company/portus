import { Plus, Trash2 } from 'lucide-react';
import { FIELD, METHODS, removeAt, replaceAt, SELECT } from '@/components/rest-endpoint/draft';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { SearchSelect } from '@/components/ui/search-select';
import { Segment } from '@/components/ui/segment';
import { Textarea } from '@/components/ui/textarea';
import type { HttpMethod, RestEndpointSummary } from '@/lib/types';
import type { AuthDraft, FieldsProps, LoginHeader } from './draft';
import { KEEP_SECRET } from './oauth-fields';

const MONO = `${FIELD} font-mono`;

function LoginHeaders({ headers, onChange }: { headers: LoginHeader[]; onChange: (headers: LoginHeader[]) => void }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-[475] text-[var(--title)]">Cabeçalhos do login</h3>
        <Button type="button" variant="outline" size="sm" className="max-lg:h-10" onClick={() => onChange([...headers, { name: '', value: '', secret: true }])}><Plus aria-hidden="true" /> Cabeçalho</Button>
      </div>
      <ul className="mt-2 grid gap-2">
        {headers.map((header, index) => {
          const name = header.name || `cabeçalho ${index + 1}`;
          return (
            <li key={index} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto]">
              <Input aria-label={`Nome do cabeçalho ${index + 1}`} className={`${MONO} max-sm:col-span-3`} placeholder="X-Api-Key" value={header.name} onChange={(event) => onChange(replaceAt(headers, index, { name: event.target.value }))} />
              <Input aria-label={`Valor de ${name}`} type={header.secret ? 'password' : 'text'} autoComplete="off" className={MONO} placeholder={header.valueSet ? 'Salvo. Deixe vazio para manter' : 'Valor'} value={header.value} onChange={(event) => onChange(replaceAt(headers, index, { value: event.target.value }))} />
              <label className="flex items-center gap-2 text-[13px] text-[var(--title)] max-lg:min-h-10"><Checkbox checked={header.secret} onCheckedChange={(value) => onChange(replaceAt(headers, index, { secret: value === true }))} /> Esconder</label>
              <IconButton type="button" className="max-lg:size-10" aria-label={`Tirar ${name}`} onClick={() => onChange(removeAt(headers, index))}><Trash2 aria-hidden="true" /></IconButton>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Login próprio da API: por um endpoint que já existe no Plugway ou por um endereço informado aqui. */
export function LoginFields({ draft, patch, errors, endpoints, serviceId }: FieldsProps & { endpoints: RestEndpointSummary[]; serviceId: string }) {
  // Os endpoints da própria API são os candidatos mais prováveis, então vêm antes.
  const own = (endpoint: RestEndpointSummary) => Number(endpoint.serviceId !== serviceId);
  const sorted = [...endpoints].sort((a, b) => own(a) - own(b) || a.name.localeCompare(b.name, 'pt-BR'));
  return (
    <>
      <Segment label="De onde vem o token" className="justify-self-start" value={draft.source} onChange={(source) => patch({ source })} options={[{ value: 'endpoint', label: 'Endpoint já criado' }, { value: 'direct', label: 'Outro endereço' }]} />
      {draft.source === 'endpoint' ? (
        <>
          <FormField id="auth-endpoint" label="Endpoint que gera o token" required error={errors.authEndpointId} hint="Ele usa os próprios cabeçalhos, sem o token desta API.">
            {(control) => (
              <SearchSelect {...control} className={SELECT} value={draft.authEndpointId} onValueChange={(authEndpointId) => patch({ authEndpointId })}>
                <option value="">Escolha um endpoint</option>
                {sorted.map((endpoint) => <option key={endpoint.id} value={endpoint.id}>{`${endpoint.method} ${endpoint.name}${endpoint.serviceId === serviceId ? ', desta API' : ''}`}</option>)}
              </SearchSelect>
            )}
          </FormField>
          <FormField id="auth-request-body" label="Corpo do login, em JSON" optional hint={draft.saved.requestBody ? KEEP_SECRET : 'Fica criptografado.'}>
            <Textarea rows={3} spellCheck={false} className="code-block" placeholder='{"usuario": "...", "senha": "..."}' value={draft.requestBody} onChange={(event) => patch({ requestBody: event.target.value })} />
          </FormField>
        </>
      ) : (
        <>
          <div className="grid items-start gap-4 sm:grid-cols-[128px_minmax(0,1fr)]">
            <FormField id="auth-method" label="Método">
              {(control) => <SearchSelect {...control} className={SELECT} value={draft.method} onValueChange={(method) => patch({ method: method as HttpMethod })}>{METHODS.map((method) => <option key={method} value={method}>{method}</option>)}</SearchSelect>}
            </FormField>
            <FormField id="auth-login-url" label="Endereço do login" required error={errors.tokenUrl}><Input type="url" className={MONO} placeholder="https://api.empresa.com/login" value={draft.tokenUrl} onChange={(event) => patch({ tokenUrl: event.target.value })} /></FormField>
          </div>
          <LoginHeaders headers={draft.headers} onChange={(headers) => patch({ headers })} />
          <div className="grid items-start gap-4 sm:grid-cols-[160px_minmax(0,1fr)]">
            <FormField id="auth-body-format" label="Formato do corpo">
              {(control) => (
                <SearchSelect {...control} className={SELECT} value={draft.bodyFormat} onValueChange={(value) => patch({ bodyFormat: value as AuthDraft['bodyFormat'] })}>
                  <option value="json">JSON</option>
                  <option value="form">Formulário</option>
                  <option value="none">Sem corpo</option>
                </SearchSelect>
              )}
            </FormField>
            {draft.bodyFormat !== 'none' && (
              <FormField id="auth-body" label="Corpo do login" hint={draft.saved.body ? KEEP_SECRET : 'Fica criptografado.'}>
                <Textarea rows={3} spellCheck={false} className="code-block" placeholder={draft.bodyFormat === 'form' ? 'client_id=abc&client_secret=xyz' : '{"apiKey": "..."}'} value={draft.body} onChange={(event) => patch({ body: event.target.value })} />
              </FormField>
            )}
          </div>
        </>
      )}
      <FormField id="auth-token-path" label="Onde o token aparece na resposta" required error={errors.tokenPath} hint="O caminho no JSON, como access_token ou data.token. Use $raw quando a resposta é o próprio token.">
        <Input className={MONO} value={draft.tokenPath} onChange={(event) => patch({ tokenPath: event.target.value })} />
      </FormField>
    </>
  );
}
