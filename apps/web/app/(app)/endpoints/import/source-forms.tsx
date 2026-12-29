'use client';

import { useRef, useState, type FormEvent } from 'react';
import { FileUp, Plus } from 'lucide-react';
import { blankHeader, HeaderFields, headerPayload, type HeaderField } from '@/components/rest-apis/header-fields';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import type { PreviewSource } from './use-import-preview';

const MAX_FILE = 10 * 1024 * 1024;
type OnRead = (source: PreviewSource, label: string) => void;

export function LinkSource({ onRead }: { onRead: OnRead }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [locked, setLocked] = useState(false);
  const [headers, setHeaders] = useState<HeaderField[]>([{ name: 'Authorization', value: '' }]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const link = url.trim();
    if (!URL.canParse(link) || !/^https?:/.test(link)) return setError('Cole um link completo, que comece com https://');
    const filled = locked ? headerPayload(headers).filter((header) => header.value) : [];
    onRead({ mode: 'url', url: link, ...(filled.length ? { headers: Object.fromEntries(filled.map(({ name, value }) => [name, value])) } : {}) }, new URL(link).hostname);
  }

  return (
    <form onSubmit={submit} noValidate className="grid max-w-[880px] gap-4">
      <FormField id="import-url" label="Link da documentação" error={error} hint="Aceita OpenAPI, Swagger, Postman e páginas de documentação, como Scribe, ReadMe, Redoc e Stoplight.">
        <Input type="url" autoComplete="off" spellCheck={false} className="h-10 font-mono" placeholder="https://api.empresa.com/openapi.json" value={url} onChange={(event) => { setUrl(event.target.value); setError(''); }} />
      </FormField>
      <label className="flex min-h-8 items-center gap-2 text-[13px] text-[var(--title)] max-lg:min-h-10">
        <Checkbox checked={locked} onCheckedChange={(value) => setLocked(value === true)} /> A documentação pede senha ou token
      </label>
      {locked && (
        <div className="grid justify-items-start gap-3">
          <div className="w-full"><HeaderFields fields={headers} onChange={setHeaders} /></div>
          <Button variant="link" type="button" className="px-0 max-lg:min-h-10" onClick={() => setHeaders([...headers, blankHeader()])}><Plus aria-hidden="true" /> Outro cabeçalho</Button>
          <p className="text-[13px] text-[var(--muted)]">Usados só para ler a documentação. Não ficam salvos.</p>
        </div>
      )}
      <Button type="submit" size="lg" className="justify-self-start" disabled={!url.trim()}>Ler documentação</Button>
    </form>
  );
}

export function FileSource({ onRead }: { onRead: OnRead }) {
  const picker = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);

  async function load(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_FILE) return setError('O arquivo passa de 10 MB. Envie uma versão menor.');
    try {
      setText(await file.text());
      setFileName(file.name);
      setError('');
    } catch {
      setError('Não foi possível ler o arquivo. Escolha de novo.');
    }
  }

  return (
    <form noValidate className="grid max-w-[880px] gap-4" onSubmit={(event) => { event.preventDefault(); onRead({ mode: 'document', content: text }, fileName || 'o arquivo'); }}>
      <div onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
        onDrop={(event) => { event.preventDefault(); setDragging(false); void load(event.dataTransfer.files[0]); }}
        className={cn('flex flex-wrap items-center gap-3 rounded-[var(--radius-tile)] border-2 border-dashed border-[var(--border-field)] p-4', dragging && 'border-[var(--accent)] bg-[var(--accent-soft)]')}>
        <FileUp className="size-5 shrink-0 text-[var(--title)]" aria-hidden="true" />
        <p className="min-w-0 flex-1 basis-48 text-[13px] [overflow-wrap:anywhere]" aria-live="polite">{fileName ? <>Pronto para ler: <strong className="text-[var(--title)]">{fileName}</strong></> : 'Solte aqui um arquivo JSON ou YAML, de até 10 MB.'}</p>
        <Button type="button" variant="outline" className="max-lg:h-10" onClick={() => picker.current?.click()}>Escolher arquivo</Button>
        <input ref={picker} type="file" tabIndex={-1} aria-label="Arquivo da API" className="sr-only" accept=".json,.yaml,.yml,application/json,application/x-yaml,text/yaml" onChange={(event) => { void load(event.target.files?.[0]); event.target.value = ''; }} />
      </div>
      <FormField id="import-doc" label="Ou cole o conteúdo" error={error} hint="OpenAPI 3, Swagger 2 ou coleção do Postman. Referências a outros arquivos não são lidas.">
        <Textarea rows={9} spellCheck={false} className="font-mono text-[12px]" placeholder={'openapi: 3.0.3\ninfo:\n  title: Minha API'} value={text} onChange={(event) => { setText(event.target.value); setFileName(''); setError(''); }} />
      </FormField>
      <Button type="submit" size="lg" className="justify-self-start" disabled={!text.trim()}>Ler arquivo</Button>
    </form>
  );
}
