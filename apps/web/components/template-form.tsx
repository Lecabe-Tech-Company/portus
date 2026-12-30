'use client';

import { SearchSelect } from '@/components/ui/search-select';

import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'react-toastify';
import { ConnectorLogoField } from '@/components/connector-logo';
import { Button, IconButton } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { slugify } from '@/lib/hooks';
import type { ConfigField, Template, Transport, UpstreamAuth } from '@/lib/types';

const select = 'h-10 w-full';
const control = 'h-10';
const mono = 'code-block h-10';

const EMPTY_FIELD: ConfigField = { key: '', label: '', description: '', required: true, secret: true, target: 'env', name: '' };

/** Envio de um MCP para o catálogo (ou nova versão de um existente via `base`). */
export function TemplateDialog({ open, onOpenChange, base, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; base?: Template | null; onSaved: () => void }) {
  const [f, setF] = useState({
    name: base?.name ?? '',
    slug: base?.slug ?? '',
    description: base?.description ?? '',
    logoUrl: base?.logoUrl ?? null as string | null,
    transport: (base?.transport ?? 'stdio') as Transport,
    runtime: (base?.runtime ?? 'node') as 'node' | 'python',
    command: base?.command ?? '',
    args: (base?.args ?? []).join(' '),
    packageRef: base?.packageRef ?? '',
    url: base?.url ?? '',
    upstreamAuth: (base?.upstreamAuth ?? 'none') as UpstreamAuth,
    oauthScopes: base?.oauthScopes ?? '',
    visibility: base?.visibility ?? 'public',
    setupGuide: base?.setupGuide ?? '',
    usageGuide: base?.usageGuide ?? '',
    videoUrl: base?.videoUrl ?? '',
  });
  const [fields, setFields] = useState<ConfigField[]>(base?.configSchema ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((s) => ({ ...s, [k]: v }));
  const stdio = f.transport === 'stdio';

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    const body = {
      name: f.name,
      slug: f.slug,
      description: f.description,
      logoUrl: f.logoUrl,
      transport: f.transport,
      ...(stdio
        ? { runtime: f.runtime, packageRef: f.packageRef, command: f.command || undefined, args: f.args.trim() ? f.args.trim().split(/\s+/) : [] }
        : { url: f.url, upstreamAuth: f.upstreamAuth, oauthScopes: f.upstreamAuth === 'oauth' ? f.oauthScopes || undefined : undefined }),
      configSchema: fields.filter((c) => c.key).map((c) => ({ ...c, name: c.name || (c.target === 'arg' ? '' : c.key) })),
      visibility: f.visibility,
      setupGuide: f.setupGuide.trim() || undefined,
      usageGuide: f.usageGuide.trim() || undefined,
      videoUrl: f.videoUrl.trim() || undefined,
      ...(base ? { supersedesId: base.id } : {}),
    };
    try {
      const t = await api.post<Template>('/templates', body);
      toast.success(t.status === 'approved' ? 'Publicado no catálogo.' : 'Enviado para revisão. Você já pode instalar.');
      onSaved();
    } catch (err) {
      setErrors(fieldErrors(err));
      toast.error(errorMessage(err));
    }
    setSaving(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg">
        <form onSubmit={save} noValidate className="flex min-h-0 flex-col">
          <DialogHeader>
            <div>
              <DialogTitle>{base ? `Nova versão de ${base.name}` : 'Publicar conector'}</DialogTitle>
              <DialogDescription>Passa por revisão antes de ficar público. Use sempre a versão exata do pacote.</DialogDescription>
            </div>
          </DialogHeader>
          <DialogBody className="grid gap-4">
            <ConnectorLogoField
              value={f.logoUrl}
              name={f.name || 'conector'}
              transport={f.transport}
              onChange={(next) => set('logoUrl', next)}
              error={errors.logoUrl}
            />
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <FormField id="t-name" label="Nome" required error={errors.name}>
                <Input className={control} value={f.name} onChange={(e) => { set('name', e.target.value); if (!base) set('slug', slugify(e.target.value)); }} />
              </FormField>
              <FormField id="t-slug" label="Identificador" required error={errors.slug}>
                <Input className={mono} value={f.slug} disabled={Boolean(base)} onChange={(e) => set('slug', e.target.value.toLowerCase())} />
              </FormField>
            </div>
            <FormField id="t-desc" label="Descrição" optional error={errors.description}>
              <Textarea rows={2} value={f.description} onChange={(e) => set('description', e.target.value)} />
            </FormField>
            <div className="grid items-start gap-4 sm:grid-cols-2">
              <FormField id="t-transport" label="Tipo">
                <SearchSelect className={select} value={f.transport} onValueChange={(nextValue) => set('transport', nextValue as Transport)}>
                  <option value="stdio">Pacote (npx / uvx)</option>
                  <option value="http">Remoto, HTTP</option>
                  <option value="sse">Remoto, SSE (legado)</option>
                </SearchSelect>
              </FormField>
              <FormField id="t-vis" label="Visibilidade">
                <SearchSelect className={select} value={f.visibility} onValueChange={(nextValue) => set('visibility', nextValue as 'public' | 'private')}>
                  <option value="public">Público (após aprovação)</option>
                  <option value="private">Só para mim</option>
                </SearchSelect>
              </FormField>
            </div>
            {stdio ? (
              <>
                <div className="grid items-start gap-4 sm:grid-cols-[160px_1fr]">
                  <FormField id="t-runtime" label="Runtime" error={errors.runtime}>
                    <SearchSelect className={select} value={f.runtime} onValueChange={(nextValue) => set('runtime', nextValue as 'node' | 'python')}>
                      <option value="node">Node (npx)</option>
                      <option value="python">Python (uvx)</option>
                    </SearchSelect>
                  </FormField>
                  <FormField
                    id="t-pkg"
                    label="Pacote"
                    required
                    hint={
                      f.runtime === 'node'
                        ? 'Só o nome usa a última versão do npm, fixada no envio. Ou pacote@1.2.3, github:dono/repo#<sha de 40>.'
                        : 'Só o nome usa a última versão do PyPI, fixada no envio. Ou pacote==1.2.3, git+https://github.com/dono/repo@<sha>.'
                    }
                    error={errors.packageRef}
                  >
                    <Input className={mono} value={f.packageRef} onChange={(e) => set('packageRef', e.target.value.trim())} />
                  </FormField>
                </div>
                <div className="grid items-start gap-4 sm:grid-cols-2">
                  {f.runtime === 'python' && (
                    <FormField id="t-cmd" label="Executável" optional hint="Se diferente do nome do pacote." error={errors.command}>
                      <Input className={mono} value={f.command} onChange={(e) => set('command', e.target.value)} />
                    </FormField>
                  )}
                  <FormField id="t-args" label="Argumentos fixos" optional hint="Separados por espaço." error={errors.args}>
                    <Input className={mono} value={f.args} onChange={(e) => set('args', e.target.value)} />
                  </FormField>
                </div>
              </>
            ) : (
              <>
                <FormField id="t-url" label="URL" required error={errors.url}>
                  <Input className={mono} placeholder="https://mcp.exemplo.com/mcp" value={f.url} onChange={(e) => set('url', e.target.value)} />
                </FormField>
                <div className="grid items-start gap-4 sm:grid-cols-2">
                  <FormField id="t-auth" label="Autenticação" error={errors.upstreamAuth}>
                    <SearchSelect className={select} value={f.upstreamAuth} onValueChange={(nextValue) => set('upstreamAuth', nextValue as UpstreamAuth)}>
                      <option value="none">Nenhuma</option>
                      <option value="headers">Token ou chave (campos abaixo)</option>
                      <option value="oauth">Login no provedor (OAuth)</option>
                    </SearchSelect>
                  </FormField>
                  {f.upstreamAuth === 'oauth' && (
                    <FormField id="t-scopes" label="Escopos padrão" optional error={errors.oauthScopes}>
                      <Input className={mono} value={f.oauthScopes} onChange={(e) => set('oauthScopes', e.target.value)} />
                    </FormField>
                  )}
                </div>
              </>
            )}

            <div className="grid gap-2">
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-semibold text-[var(--title)]">Campos de configuração</h3>
                <Button type="button" variant="outline" onClick={() => setFields([...fields, { ...EMPTY_FIELD, target: stdio ? 'env' : 'header' }])}>
                  <Plus /> Adicionar campo
                </Button>
              </div>
              <p className="text-[13px] text-[var(--muted)]">O que cada pessoa preenche ao conectar, como chaves e endereços.</p>
              {errors.configSchema && <p className="text-[13px] text-[var(--danger)]">{errors.configSchema}</p>}
              {fields.map((c, i) => {
                const upd = (patch: Partial<ConfigField>) => setFields(fields.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                return (
                  <div key={i} className="grid gap-3 rounded-xl bg-[var(--tile)] p-4">
                    <div className="grid gap-2 sm:grid-cols-[1fr_1fr_144px_auto]">
                      <Input aria-label="Chave" placeholder="GITHUB_TOKEN" className={mono} value={c.key} onChange={(e) => upd({ key: e.target.value.replace(/[^\w]/g, '') })} />
                      <Input aria-label="Rótulo" className={control} placeholder="Token do GitHub" value={c.label} onChange={(e) => upd({ label: e.target.value })} />
                      <SearchSelect aria-label="Destino" className={select} value={c.target} onValueChange={(nextValue) => upd({ target: nextValue as ConfigField['target'] })}>
                        {stdio ? <option value="env">Env var</option> : <option value="header">Header</option>}
                        {stdio && <option value="arg">Argumento</option>}
                      </SearchSelect>
                      <IconButton type="button" className="size-10" aria-label="Remover campo" onClick={() => setFields(fields.filter((_, j) => j !== i))}>
                        <Trash2 />
                      </IconButton>
                    </div>
                    <div className="grid gap-2 sm:grid-cols-[1fr_auto_auto] sm:items-center">
                      <Input
                        aria-label="Nome no destino"
                        className={mono}
                        placeholder={c.target === 'arg' ? '--token (vazio = posicional)' : c.target === 'header' ? 'X-API-Key' : 'Nome da env (padrão: a chave)'}
                        value={c.name}
                        onChange={(e) => upd({ name: e.target.value })}
                      />
                      <label className="flex min-h-10 items-center gap-2 text-[13px]"><Checkbox checked={c.required} onCheckedChange={(v) => upd({ required: Boolean(v) })} /> Obrigatório</label>
                      <label className="flex min-h-10 items-center gap-2 text-[13px]"><Checkbox checked={c.secret} onCheckedChange={(v) => upd({ secret: Boolean(v) })} /> Segredo</label>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid gap-3 border-t border-[var(--border)] pt-4">
              <div>
                <h3 className="text-[14px] font-semibold text-[var(--title)]">Guias e vídeo</h3>
                <p className="text-[13px] text-[var(--muted)]">
                  Opcionais e revisados junto com o conector. Markdown simples: títulos, listas, **negrito**, `código` e links https. HTML não é interpretado.
                </p>
              </div>
              <FormField
                id="t-setup"
                label="Como configurar"
                optional
                hint="Aparece quando o conector precisa de ação (ex.: criar o app OAuth). Use {{callbackUrl}} para a URL de callback do Plugway; não peça para colar segredos fora do Plugway."
                error={errors.setupGuide}
              >
                <Textarea rows={5} maxLength={20000} value={f.setupGuide} onChange={(e) => set('setupGuide', e.target.value)} />
              </FormField>
              <FormField
                id="t-usage"
                label="Como usar"
                optional
                hint="O que o conector faz, exemplos de pedidos e limites. Também é entregue ao agente (até 4.000 caracteres) quando ele consulta este MCP."
                error={errors.usageGuide}
              >
                <Textarea rows={4} maxLength={8000} value={f.usageGuide} onChange={(e) => set('usageGuide', e.target.value)} />
              </FormField>
              <FormField id="t-video" label="Vídeo de apresentação" optional hint="Link do YouTube, Vimeo ou Loom." error={errors.videoUrl}>
                <Input type="url" className={control} placeholder="https://www.youtube.com/watch?v=…" value={f.videoUrl} onChange={(e) => set('videoUrl', e.target.value)} />
              </FormField>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button type="submit" loading={saving}>Enviar para revisão</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
