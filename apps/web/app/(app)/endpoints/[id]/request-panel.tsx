import Link from 'next/link';
import { KeyRound, LockKeyhole } from 'lucide-react';
import { CodeCopyField } from '@/components/ui/code-copy-field';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import type { EndpointHookStep, RestEndpointDetail } from '@/lib/types';
import { paramKey, type EditableParam } from './endpoint-request';

const AUTH_LABEL: Record<string, string> = {
  bearer_token: 'Envia o token fixo',
  oauth2_client_credentials: 'Busca ou renova o token (OAuth)',
  oauth2_authorization_code: 'Renova o login no provedor (OAuth)',
  custom_token: 'Busca ou renova o token',
};

const TYPE_HINT: Record<EditableParam['type'], string> = { string: 'Texto', integer: 'Número inteiro', number: 'Número', boolean: 'true ou false' };

const Note = ({ children }: { children: React.ReactNode }) => (
  <p className="mt-4 flex items-start gap-2 text-[13px] leading-5 text-[var(--muted)]"><LockKeyhole className="mt-0.5 size-4 shrink-0" aria-hidden="true" /><span className="min-w-0 [overflow-wrap:anywhere]">{children}</span></p>
);

function ParamFields({ endpoint, params, values, onValue }: { endpoint: RestEndpointDetail; params: EditableParam[]; values: Record<string, string>; onValue: (key: string, value: string) => void }) {
  const hidden = endpoint.urlParams.filter((param) => param.hidden).map((param) => param.name);
  return (
    <>
      {!params.length && <p className="text-[13px] text-[var(--muted)]">Este endpoint não pede nenhum valor. É só executar.</p>}
      <ul className="grid gap-x-4 gap-y-3 2xl:grid-cols-2">
        {params.map((param) => {
          const key = paramKey(param);
          return (
            <li key={`${param.in}-${param.name}`} className="min-w-0">
              <label htmlFor={`param-${param.in}-${param.name}`} className="mb-1 flex flex-wrap items-baseline gap-x-2 text-[13px] leading-5">
                <span className="font-mono text-[var(--title)] [overflow-wrap:anywhere]">{key}</span>
                <span className="text-[var(--muted)]">{param.in === 'path' ? 'no caminho' : 'na busca'}{param.required ? ', obrigatório' : ''}{param.multiple ? ', separe por vírgula' : ''}</span>
              </label>
              <Input id={`param-${param.in}-${param.name}`} className="font-mono max-lg:h-10" required={param.required} placeholder={param.description || TYPE_HINT[param.type]} value={values[key] ?? param.defaultValue ?? ''} onChange={(event) => onValue(key, event.target.value)} />
            </li>
          );
        })}
      </ul>
      {endpoint.urlParams.some((param) => param.variableName) && <Note>Os valores protegidos vêm de Segredos e variáveis e não aparecem aqui.</Note>}
      {hidden.length > 0 && <Note>Vão sozinhos em toda chamada: {hidden.join(', ')}.</Note>}
    </>
  );
}

function HookStep({ hook, when }: { hook: EndpointHookStep; when: string }) {
  return (
    <li className="flex min-h-12 items-center gap-3 border-t border-[var(--border)] py-2">
      <span className="w-14 shrink-0 font-mono text-[12px] text-[var(--muted)]">{hook.endpointMethod}</span>
      <span className="min-w-0"><Link className="font-[475] text-[var(--title)] underline-offset-4 hover:underline" href={`/endpoints/${hook.endpointId}`}>{hook.label || hook.endpointName || hook.endpointSlug}</Link><span className="block text-[var(--muted)]">{when}. Se falhar, {hook.onError === 'abort' ? 'para tudo' : 'continua'}.</span></span>
    </li>
  );
}

function Schema({ title, value }: { title: string; value: Record<string, unknown> | null }) {
  if (!value) return null;
  return (
    <details>
      <summary className="inline-flex min-h-8 items-center font-[475] text-[var(--accent-strong)] max-lg:min-h-10">{title}</summary>
      <pre className="code-block mt-1 max-h-80 overflow-auto rounded-[var(--radius-control)] bg-[var(--tile)] p-3 text-[12px] text-[var(--title)]">{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}

/** Lado esquerdo do teste: valores, cabeçalhos, corpo e o que roda antes e depois. */
export function RequestPanel({ endpoint, params, values, onValue, body, onBody }: {
  endpoint: RestEndpointDetail;
  params: EditableParam[];
  values: Record<string, string>;
  onValue: (key: string, value: string) => void;
  body: string;
  onBody: (value: string) => void;
}) {
  const inheritsAuth = Boolean(endpoint.service?.authType && endpoint.service.authType !== 'none' && endpoint.useServiceAuth !== false);
  const before = endpoint.hooks?.pre ?? [];
  const after = endpoint.hooks?.post ?? [];
  const hasBody = endpoint.method !== 'GET';
  const count = (total: number) => (total ? <span className="tabular text-[12px]">{total}</span> : null);
  return (
    <Tabs defaultValue={hasBody && !params.length ? 'body' : 'params'} className="flex min-h-0 flex-1 flex-col">
      <TabsList aria-label="Partes da chamada" className="shrink-0">
        <TabsTrigger value="params">Valores {count(params.length)}</TabsTrigger>
        {hasBody && <TabsTrigger value="body">Corpo</TabsTrigger>}
        <TabsTrigger value="headers">Cabeçalhos {count(endpoint.headers.length)}</TabsTrigger>
        <TabsTrigger value="flow">Antes e depois {count(before.length + after.length + (inheritsAuth ? 1 : 0))}</TabsTrigger>
        <TabsTrigger value="details">Detalhes</TabsTrigger>
      </TabsList>
      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1 pt-4 text-[13px] leading-5 [scrollbar-width:thin]">
        <TabsContent value="params"><ParamFields endpoint={endpoint} params={params} values={values} onValue={onValue} /></TabsContent>
        {hasBody && (
          <TabsContent value="body">
            <Textarea aria-label="Corpo da chamada, em JSON" rows={12} spellCheck={false} className="code-block" placeholder="{}" value={body} onChange={(event) => onBody(event.target.value)} />
          </TabsContent>
        )}
        <TabsContent value="headers">
          {!endpoint.headers.length && <p className="text-[var(--muted)]">Nenhum cabeçalho fixo neste endpoint.</p>}
          <ul>
            {endpoint.headers.map((header, index) => (
              <li key={index} className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 border-b border-[var(--border)] py-2 font-mono text-[12px]">
                <span className="text-[var(--title)]">{header.name}</span>
                <span className="min-w-0 text-[var(--muted)] [overflow-wrap:anywhere]">{header.template ?? (header.secret ? 'valor protegido' : header.value || 'vazio')}</span>
              </li>
            ))}
          </ul>
          {inheritsAuth && <Note>A autenticação de {endpoint.service!.name} entra sozinha em cada chamada.</Note>}
        </TabsContent>
        <TabsContent value="flow">
          <ol className="[&>li:first-child]:border-t-0">
            {inheritsAuth && (
              <li className="flex min-h-12 items-center gap-3 py-2">
                <KeyRound className="ml-1 mr-9 size-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                <span className="min-w-0"><span className="font-[475] text-[var(--title)]">{AUTH_LABEL[endpoint.service!.authType ?? ''] ?? 'Autentica'}</span><span className="block text-[var(--muted)]">Credenciais de {endpoint.service!.name}.</span></span>
              </li>
            )}
            {before.map((hook) => <HookStep key={hook.id} hook={hook} when="Antes" />)}
            <li className="flex min-h-12 items-center gap-3 border-t border-[var(--border)] py-2">
              <span className="w-14 shrink-0 font-mono text-[12px] text-[var(--muted)]">{endpoint.method}</span><strong className="min-w-0 text-[var(--title)]">{endpoint.name}</strong>
            </li>
            {after.map((hook) => <HookStep key={hook.id} hook={hook} when="Depois, se der certo" />)}
          </ol>
          <Link href={`/endpoints/${endpoint.id}/edit?aba=fluxo`} className="mt-2 inline-flex min-h-8 items-center font-[475] text-[var(--accent-strong)] underline-offset-4 hover:underline max-lg:min-h-10">Mudar o que roda antes e depois</Link>
        </TabsContent>
        <TabsContent value="details">
          {endpoint.description && <p className="mb-4 [overflow-wrap:anywhere]">{endpoint.description}</p>}
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-6 gap-y-2">
            <dt className="text-[var(--muted)]">Identificador</dt><dd><CodeCopyField value={endpoint.slug} ariaLabel="Copiar identificador" /></dd>
            <dt className="text-[var(--muted)]">Tempo máximo</dt><dd>{Math.round(endpoint.timeoutMs / 1000)} segundos</dd>
            <dt className="text-[var(--muted)]">O agente recebe</dt><dd>{endpoint.responsePolicy === 'redacted_body' ? 'O corpo, com credenciais mascaradas' : 'Só o status quando a chamada usa credenciais'}</dd>
          </dl>
          <div className="mt-4 grid justify-items-start gap-1 [&>details]:w-full">
            <Schema title="Formato do corpo" value={endpoint.inputSchema} />
            <Schema title="Formato da resposta" value={endpoint.outputSchema} />
          </div>
        </TabsContent>
      </div>
    </Tabs>
  );
}
