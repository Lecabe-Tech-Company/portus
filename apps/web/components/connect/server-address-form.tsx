import { Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import type { ConnectState, ServerFinding } from './use-connect';

const FOUND: Record<ServerFinding, string> = {
  oauth: 'O servidor usa login OAuth e cadastra o Plugway sozinho.',
  app: 'O servidor usa login OAuth, mas exige um app cadastrado por você.',
  unknown: 'Não encontramos login OAuth neste endereço. Se ele pede token ou chave, escolha abaixo.',
};

/** Nome e endereço do servidor, com a verificação de como ele pede para conectar. */
export function ServerAddressForm({ connect }: { connect: ConnectState }) {
  const { values, edit, errors, finding, checking, phase, verify } = connect;
  const locked = phase !== 'form';
  return (
    <form
      noValidate
      onSubmit={(event) => { event.preventDefault(); if (!checking && !locked) void verify(); }}
      className="mt-4 grid shrink-0 items-start gap-x-4 gap-y-3 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]"
    >
      <FormField id="connect-name" label="Nome" error={errors.name}>
        <Input className="h-10" placeholder="Ex.: Linear da equipe" autoComplete="off" disabled={locked} value={values.name} onChange={(event) => edit({ name: event.target.value })} />
      </FormField>
      <FormField id="connect-url" label="URL do servidor MCP" error={errors.url} hint={<span role="status">{finding ? FOUND[finding] : 'Use o endereço público que o serviço informa. Costuma terminar em /mcp.'}</span>}>
        <Input type="url" className="code-block h-10" placeholder="https://mcp.exemplo.com/mcp" autoComplete="off" spellCheck={false} disabled={locked} value={values.url} onChange={(event) => edit({ url: event.target.value })} />
      </FormField>
      <Button type="submit" variant="outline" className="h-10 md:mt-7" loading={checking} disabled={locked}><Search /> Verificar</Button>
    </form>
  );
}
