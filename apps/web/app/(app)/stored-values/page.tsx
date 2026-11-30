'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { LockKeyhole, Braces, Plus, Pencil, Trash2, ArrowUpRight } from 'lucide-react';
import { toast } from 'react-toastify';
import { PageHeader } from '@/components/page-header';
import { Panel, PanelHead } from '@/components/panel';
import { ErrorState } from '@/components/empty-state';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/components/ui/form-field';
import { Badge } from '@/components/ui/badge';
import { confirmAction } from '@/components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { api, errorMessage } from '@/lib/api';
import { useApi, relativeTime } from '@/lib/hooks';
import type { StoredValueMetadata, StoredValueUsage } from '@/lib/types';

type Kind = StoredValueMetadata['kind'];
const SELECT = 'h-8 w-full rounded-[var(--radius-control)] border border-[var(--border)] bg-white px-2 text-[13px]';

function ValueEditor({ item, onClose, onSaved }: { item: StoredValueMetadata | null; onClose:()=>void; onSaved:()=>void }) {
  const [kind,setKind]=useState<Kind>(item?.kind??'secret');
  const [name,setName]=useState(item?.name??'');
  const [description,setDescription]=useState(item?.description??'');
  const [value,setValue]=useState(item?.kind==='variable'?item.value??'':'');
  const [origins,setOrigins]=useState(item?.allowedOrigins.join('\n')??'');
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  async function submit(e:React.FormEvent){
    e.preventDefault();
    setSaving(true);setError('');
    const allowedOrigins=kind==='secret'?origins.split(/[\n,]/).map(x=>x.trim()).filter(Boolean):[];
    try{
      if(item){
        await api.patch('/stored-values/'+item.id,{revision:item.revision,description,allowedOrigins,...(kind==='variable'||value!==''?{value}:{})});
      }else await api.post('/stored-values',{name,kind,description,value,allowedOrigins});
      setValue('');toast.success(item?'Valor atualizado.':'Valor criado.');onSaved();
    }catch(err){setError(errorMessage(err));}
    finally{setSaving(false);}
  }
  return <Dialog open onOpenChange={open=>{if(!open&&!saving)onClose();}}>
    <DialogContent size="md">
      <DialogHeader>
        <DialogTitle>{item?'Editar '+item.name:'Novo Secret ou Variable'}</DialogTitle>
        <DialogDescription>{item?'Nome e tipo são imutáveis.':'O valor ficará disponível apenas na sua conta.'}</DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} className="grid gap-4">
        <FormField id="sv-kind" label="Tipo" required>
          <select className={SELECT} value={kind} disabled={Boolean(item)} onChange={e=>{setKind(e.target.value as Kind);setValue('');}}>
            <option value="secret">Secret — confidencial</option>
            <option value="variable">Variable — não confidencial</option>
          </select>
        </FormField>
        <FormField id="sv-name" label="Nome" hint="Letras maiúsculas, números e underscore. Ex.: GITHUB_TOKEN." required>
          <Input value={name} onChange={e=>setName(e.target.value.toUpperCase())} disabled={Boolean(item)} maxLength={64} required autoComplete="off" className="code-block" />
        </FormField>
        <FormField id="sv-description" label="Descrição" optional hint="Não coloque credenciais na descrição.">
          <Textarea rows={2} value={description} onChange={e=>setDescription(e.target.value)} maxLength={500}/>
        </FormField>
        <FormField id="sv-value" label={kind==='secret'?'Valor secreto':'Valor'} required={!item&&kind==='secret'} hint={kind==='secret'&&item?'Deixe vazio para manter o valor armazenado. Preencha para rotacionar.':kind==='variable'?'Não use Variables para armazenar credenciais.':'O valor nunca será exibido depois de salvo.'}>
          <Input type={kind==='secret'?'password':'text'} value={value} onChange={e=>setValue(e.target.value)} autoComplete="new-password" maxLength={8192} required={!item&&kind==='secret'} placeholder={item&&kind==='secret'?'••••••••':''} />
        </FormField>
        {kind==='secret'&&<FormField id="sv-origins" label="Origens HTTPS autorizadas" required hint="Uma origem por linha, sem path. Ex.: https://api.github.com">
          <Textarea rows={3} className="code-block" value={origins} onChange={e=>setOrigins(e.target.value)} required />
        </FormField>}
        {error&&<ErrorState message={error}/>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="submit" loading={saving}>{item?'Salvar alterações':'Criar valor'}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}

function Usage({item,onClose}:{item:StoredValueMetadata;onClose:()=>void}){
  const {data,error,loading}=useApi<StoredValueUsage[]>('/stored-values/'+item.id+'/where-used');
  return <Dialog open onOpenChange={open=>!open&&onClose()}>
    <DialogContent size="md">
      <DialogHeader><DialogTitle>Onde é usado: {item.name}</DialogTitle><DialogDescription>Endpoints REST que referenciam este valor.</DialogDescription></DialogHeader>
      <div className="grid gap-2">
        {loading&&<p className="text-[13px] text-[var(--muted)]">Carregando…</p>}
        {error&&<ErrorState message={error}/>}
        {!loading&&!error&&!data?.length&&<p className="text-[13px] text-[var(--muted)]">Nenhum endpoint utiliza este valor.</p>}
        {data?.map(e=><Link key={e.id} href={'/endpoints/'+e.id} className="flex items-center gap-3 rounded-lg border border-[var(--border)] p-3 hover:bg-[var(--surface-footer)]"><Badge variant="outline">{e.method}</Badge><span className="min-w-0 flex-1 text-[13px]">{e.name}<span className="block text-[11px] text-[var(--muted)]">{e.slug}</span></span>{!e.enabled&&<Badge variant="neutral">Desativado</Badge>}<ArrowUpRight className="size-4"/></Link>)}
      </div>
      <DialogFooter><Button variant="outline" onClick={onClose}>Fechar</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

export default function StoredValuesPage(){
  const {data,error,loading,reload}=useApi<StoredValueMetadata[]>('/stored-values');
  const [filter,setFilter]=useState<'all'|Kind>('all');
  const [q,setQ]=useState('');
  const [editor,setEditor]=useState<StoredValueMetadata|null|undefined>(undefined);
  const [usage,setUsage]=useState<StoredValueMetadata|null>(null);
  const [deleting,setDeleting]=useState<string|null>(null);
  const rows=useMemo(()=>(data??[]).filter(v=>(filter==='all'||v.kind===filter)&&v.name.toLowerCase().includes(q.trim().toLowerCase())),[data,filter,q]);
  async function remove(v:StoredValueMetadata){
    if(!await confirmAction({title:'Excluir '+v.name+'?',description:'A exclusão é permanente. Valores em uso por endpoints não podem ser excluídos.',destructive:true,confirmLabel:'Excluir'}))return;
    setDeleting(v.id);
    try{await api.del('/stored-values/'+v.id,{revision:v.revision});toast.success('Valor excluído.');reload();}
    catch(err){toast.error(errorMessage(err));reload();}
    finally{setDeleting(null);}
  }
  return <div>
    <PageHeader title="Secrets & Variables" description="Gerencie credenciais e valores reutilizáveis dos seus endpoints REST. Secrets nunca são revelados ao agente.">
      <Button onClick={()=>setEditor(null)}><Plus/>Novo valor</Button>
    </PageHeader>
    <div className="mb-4 grid gap-3 sm:grid-cols-2">
      <Panel><div className="flex items-start gap-3 p-4"><LockKeyhole className="size-5 text-[var(--muted)]"/><div><p className="font-medium text-[14px]">Secrets</p><p className="text-[22px] font-semibold">{(data??[]).filter(v=>v.kind==='secret').length}</p><p className="text-[12px] text-[var(--muted)]">Criptografados, com origens HTTPS autorizadas.</p></div></div></Panel>
      <Panel><div className="flex items-start gap-3 p-4"><Braces className="size-5 text-[var(--muted)]"/><div><p className="font-medium text-[14px]">Variables</p><p className="text-[22px] font-semibold">{(data??[]).filter(v=>v.kind==='variable').length}</p><p className="text-[12px] text-[var(--muted)]">Valores não confidenciais para headers, path e query.</p></div></div></Panel>
    </div>
    <Panel>
      <PanelHead title="Valores armazenados" description="Selecione um valor em Endpoints REST para reutilizá-lo."/>
      <div className="flex flex-wrap gap-2 border-b border-[var(--border)] p-4">
        <Input aria-label="Buscar por nome" placeholder="Buscar por nome…" value={q} onChange={e=>setQ(e.target.value)} className="max-w-xs"/>
        <select aria-label="Filtrar por tipo" className={SELECT+' max-w-40'} value={filter} onChange={e=>setFilter(e.target.value as 'all'|Kind)}><option value="all">Todos os tipos</option><option value="secret">Secrets</option><option value="variable">Variables</option></select>
      </div>
      {error&&<div className="p-4"><ErrorState message={error}/><Button variant="outline" onClick={reload}>Tentar novamente</Button></div>}
      {loading&&<p className="p-5 text-[13px] text-[var(--muted)]">Carregando valores…</p>}
      {!loading&&!error&&rows.length===0&&<div className="p-8 text-center"><p className="text-[14px] font-medium">Nenhum valor encontrado</p><p className="mt-1 text-[13px] text-[var(--muted)]">Cadastre seu primeiro secret ou variable.</p></div>}
      <div className="divide-y divide-[var(--border)]">
        {rows.map(v=><div key={v.id} className="flex flex-wrap items-start gap-4 p-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2"><span className="code-block break-all font-medium text-[14px]">{v.name}</span><Badge variant="outline">{v.kind==='secret'?'Secret':'Variable'}</Badge><span className="text-[11px] text-[var(--muted)]">rev. {v.revision}</span></div>
            {v.description&&<p className="mt-1 break-words text-[12px] text-[var(--muted)]">{v.description}</p>}
            <p className="code-block mt-2 break-all text-[12px]">{v.kind==='secret'?'••••••••••••':v.value||'(vazio)'}</p>
            {v.kind==='secret'&&<p className="mt-1 break-words text-[11px] text-[var(--muted)]">{v.allowedOrigins.join(' · ')}</p>}
            <p className="mt-1 text-[11px] text-[var(--muted)]">Atualizado {relativeTime(v.updatedAt)}</p>
          </div>
          <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={()=>setUsage(v)}>Onde é usado</Button><Button variant="outline" size="sm" onClick={()=>setEditor(v)}><Pencil/>Editar</Button><Button variant="destructive-outline" size="sm" loading={deleting===v.id} onClick={()=>remove(v)}><Trash2/>Excluir</Button></div>
        </div>)}
      </div>
    </Panel>
    {editor!==undefined&&<ValueEditor key={editor?.id??'new'} item={editor} onClose={()=>setEditor(undefined)} onSaved={()=>{setEditor(undefined);reload();}}/>}
    {usage&&<Usage item={usage} onClose={()=>setUsage(null)}/>}
  </div>;
}
