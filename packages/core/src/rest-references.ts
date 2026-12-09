import { z } from 'zod';
import { Prisma, prisma, type StoredValueKind, type RestEndpoint } from './db';
import { parsePublicUrl } from './net';
import { canonicalStoredOrigin, storedValueStore } from './stored-values';
import { abortable } from './rest-safety';
import type { RestHeaderSecret, UrlParamMapping, RestCallInput } from './rest';

const NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
export const valueRefSchema = z.object({ id: z.string().uuid(), name: z.string().regex(NAME), kind: z.enum(['secret','variable']) }).strict();
export type ValueRef = z.infer<typeof valueRefSchema>;
export type HeaderPart = { literal: string } | { ref: ValueRef };
export const headerPartsSchema = z.array(z.union([z.object({literal:z.string()}).strict(),z.object({ref:valueRefSchema}).strict()])).min(1).max(31);
/**
 * Partes do valor de uma query padrão oculta: literais livres, Variables e Secrets.
 * Secrets só valem para endpoint HTTPS cuja origem esteja autorizada no Secret, como nos headers.
 */
export type HiddenValuePart = { literal: string } | { ref: ValueRef };
export const hiddenValuePartsSchema = z.array(z.union([
  z.object({ literal: z.string().max(1000) }).strict(),
  z.object({ ref: valueRefSchema }).strict(),
])).min(1).max(31);
const TOKEN = /\{\{ *(secrets|variables)\.([A-Z][A-Z0-9_]{0,63}) *\}\}/g;
export function hasReferenceSyntax(value: string): boolean { return value.includes('{{') || value.includes('}}'); }
const keyAlias = (key:string) => key.toLowerCase().split(/[.\[]/,1)[0];
const SAFE_LITERAL = /^(?:(?:Bearer |Basic )|[ :;,=._-])*$/;
const BLOCKED = /^(host|content-length|connection|transfer-encoding|keep-alive|upgrade|te|trailer|proxy-connection|proxy-authorization|proxy-authenticate)$/i;
export class RestReferenceError extends Error {
  constructor() { super('Referência de Secret ou Variable inválida, indisponível ou fora da origem autorizada.'); }
}
function invalid(): never { throw new RestReferenceError(); }

export function headerTemplate(parts: HeaderPart[]): string {
  return parts.map(p=>'literal' in p?p.literal:'{{'+(p.ref.kind==='secret'?'secrets':'variables')+'.'+p.ref.name+'}}').join('');
}
function parseTemplate(template: string): Array<{literal:string}|{name:string;kind:StoredValueKind}> {
  if (typeof template!=='string'||template.length>8192) invalid();
  const parts: Array<{literal:string}|{name:string;kind:StoredValueKind}>=[];
  let last=0, count=0;
  for(const m of template.matchAll(TOKEN)){
    const literal=template.slice(last,m.index);
    if(!SAFE_LITERAL.test(literal)) invalid();
    if(literal) parts.push({literal});
    parts.push({name:m[2],kind:m[1]==='secrets'?'secret':'variable'});
    last=m.index!+m[0].length;
    if(++count>15) invalid();
  }
  const tail=template.slice(last);
  if(!count||!SAFE_LITERAL.test(tail)) invalid();
  if(tail)parts.push({literal:tail});
  return parts;
}
/** Converte o valor digitado de uma query oculta (`abc-{{variables.NOME}}`, `{{secrets.TOKEN}}`) em partes. */
function parseHiddenValue(template: string): Array<{literal:string}|{name:string;kind:StoredValueKind}> {
  if (template.length>1000) invalid();
  const parts: Array<{literal:string}|{name:string;kind:StoredValueKind}>=[];
  let last=0, count=0;
  for(const m of template.matchAll(TOKEN)){
    const literal=template.slice(last,m.index);
    if(hasReferenceSyntax(literal)) invalid();
    if(literal) parts.push({literal});
    parts.push({name:m[2],kind:m[1]==='secrets'?'secret':'variable'});
    last=m.index!+m[0].length;
    if(++count>15) invalid();
  }
  const tail=template.slice(last);
  if(!count||hasReferenceSyntax(tail)) invalid();
  if(tail) parts.push({literal:tail});
  return parts;
}
export function hiddenValueTemplate(parts: HiddenValuePart[]): string {
  return parts.map(p=>'literal' in p?p.literal:'{{'+(p.ref.kind==='secret'?'secrets':'variables')+'.'+p.ref.name+'}}').join('');
}
type Tx = Prisma.TransactionClient;
type HeaderInput = RestHeaderSecret & { template?: string };
export async function compileRestReferences(
  tx: Tx, userId:string, url:string, headers:HeaderInput[], mappings:UrlParamMapping[],
): Promise<{headers:RestHeaderSecret[];mappings:UrlParamMapping[];ids:string[]}>{
  if(/\{\{|\}\}/.test(url)) invalid();
  const ids=new Set<string>();
  if (/\{[^}]*\}/.test(url.split('://')[1]?.split(/[/?#]/)[0]??'')) invalid();
  const base=parsePublicUrl(url.replace(/\{[A-Za-z0-9_.-]+\}/g,'param'));
  const find=async (name:string,kind:StoredValueKind,id?:string):Promise<ValueRef>=>{
    const row=await tx.storedValue.findUnique({
      where:id?{userId_id:{userId,id}}:{userId_name:{userId,name}},
      select:{id:true,name:true,kind:true,allowedOrigins:true},
    });
    if(!row||row.kind!==kind||row.name!==name) invalid();
    if(kind==='secret'){
      try{if(base.protocol!=='https:'||canonicalStoredOrigin(base.origin)!==base.origin||!row.allowedOrigins.includes(base.origin))invalid();}
      catch{invalid();}
    }
    ids.add(row.id);return {id:row.id,name:row.name,kind:row.kind};
  };
  const compiled:RestHeaderSecret[]=[];
  for(const h of headers){
    const inline = hasReferenceSyntax(h.value);
    if(h.template!==undefined||h.parts!==undefined||inline){
      if(BLOCKED.test(h.name)||(h.template!==undefined && h.value)||(h.parts!==undefined && (inline||h.template!==undefined||h.value))) invalid();
      const parts:HeaderPart[]=[];
      if(h.template!==undefined||inline){
        for(const p of parseTemplate(h.template??h.value))parts.push('literal'in p?p:{ref:await find(p.name,p.kind)});
      }else{
        const result=headerPartsSchema.safeParse(h.parts);
        if(!result.success||!result.data.some(p=>'ref'in p))invalid();
        for(const p of result.data){
          if('literal'in p){if(!SAFE_LITERAL.test(p.literal))invalid();parts.push(p);}
          else parts.push({ref:await find(p.ref.name,p.ref.kind,p.ref.id)});
        }
      }
      compiled.push({name:h.name,value:'',secret:true,parts});
    }else compiled.push({name:h.name,value:h.value,secret:h.secret});
  }
  const out:UrlParamMapping[]=[];
  const reserved=new Set<string>();
  for(const m of mappings){
    if(m.hidden){
      if(m.in!=='query'||m.variableName!==undefined||m.variableRef!==undefined)invalid();
      const {valueParts:stored,...rest}=m;
      const valueParts:HiddenValuePart[]=[];
      if(stored!==undefined){
        // Já compilado (ex.: PATCH sem urlParams): revalida cada Variable pelo ID.
        const result=hiddenValuePartsSchema.safeParse(stored);
        if(!result.success||m.defaultValue)invalid();
        for(const p of result.data)valueParts.push('literal'in p?p:{ref:await find(p.ref.name,p.ref.kind,p.ref.id)});
      }else if(!hasReferenceSyntax(m.defaultValue)){out.push({...rest,hidden:true});continue;}
      else for(const p of parseHiddenValue(m.defaultValue))valueParts.push('literal'in p?p:{ref:await find(p.name,p.kind)});
      out.push({...rest,hidden:true,defaultValue:'',valueParts});
      continue;
    }
    const name=m.variableName??m.variableRef?.name;
    if(name!==undefined){
      if(!NAME.test(name)||m.defaultValue!==''||m.variableRef?.kind==='secret'||!(/^[A-Za-z0-9_-]+$/).test(m.name)||!(/^[A-Za-z0-9_-]+$/).test(m.sourceKey||m.name))invalid();
      if(m.in==='path'){
        const path=url.split(/[?#]/)[0];
        if(!path.includes('{'+m.name+'}')||url.slice(path.length).includes('{'+m.name+'}'))invalid();
      }
      const ref=await find(name,'variable',m.variableRef?.id);
      for(const key of new Set([m.name.toLowerCase(),(m.sourceKey||m.name).toLowerCase()])){
        if(reserved.has(key))invalid();reserved.add(key);
      }
      const {variableName:_,...rest}=m;
      out.push({...rest,defaultValue:'',required:false,variableRef:ref});
    }else{
      if(/\{\{|\}\}/.test(m.defaultValue))invalid();
      out.push(m);
    }
  }
  for(const m of out)if(!m.variableRef&&!m.hidden&&[m.name,m.sourceKey].some(k=>k&&reserved.has(keyAlias(k))))invalid();
  for(const k of base.searchParams.keys())if(reserved.has(keyAlias(k))&&!out.some(m=>m.variableRef&&m.in==='query'&&m.name===k))invalid();
  return {headers:compiled,mappings:out,ids:[...ids]};
}
export async function replaceRestReferences(tx:Tx,userId:string,endpointId:string,ids:string[]){
  await tx.restEndpointStoredValueRef.deleteMany({where:{userId,endpointId}});
  if(ids.length)await tx.restEndpointStoredValueRef.createMany({data:ids.map(storedValueId=>({userId,endpointId,storedValueId}))});
}
export function adminMappings(mappings:UrlParamMapping[]){
  return mappings.map(({variableRef,variableName:_,valueParts,...m})=>({
    ...m,
    ...(variableRef?{variableName:variableRef.name}:{}),
    ...(m.hidden&&valueParts?{defaultValue:hiddenValueTemplate(valueParts)}:{}),
  }));
}
/** Visão do agente: queries padrão ocultas não aparecem; Variables protegidas aparecem só pelo nome. */
export function publicMappings(mappings:UrlParamMapping[]){
  return mappings.filter(m=>!m.hidden).map(({variableRef,variableName:_,...m})=>variableRef?{name:m.name,in:m.in,type:m.type,protected:true,required:false}:m);
}
export function assertProtectedInputs(mappings:UrlParamMapping[],input:RestCallInput){
  const keys=new Set(mappings.filter(m=>m.variableRef).flatMap(m=>[m.name,m.sourceKey||m.name]).map(k=>k.toLowerCase()));
  for(const source of [input.params,input.pathParams,input.query]){
    if(source&&Object.keys(source).some(k=>keys.has(keyAlias(k))))invalid();
  }
}
function refsOf(headers:RestHeaderSecret[],mappings:UrlParamMapping[]):ValueRef[]{
  const refs:ValueRef[]=[];
  for(const h of headers){
    if(hasReferenceSyntax(h.value))invalid();
    if(h.parts===undefined)continue;
    const result=headerPartsSchema.safeParse(h.parts);
    if(!result.success||!result.data.some(p=>'ref'in p)||!h.secret||h.value||BLOCKED.test(h.name))invalid();
    for(const p of result.data)if('ref'in p)refs.push(p.ref);else if(!SAFE_LITERAL.test(p.literal))invalid();
  }
  for(const m of mappings){
    if(m.variableName!==undefined)invalid();
    if(m.hidden&&m.valueParts===undefined&&hasReferenceSyntax(m.defaultValue))invalid();
    if(m.valueParts!==undefined){
      const result=hiddenValuePartsSchema.safeParse(m.valueParts);
      if(!m.hidden||m.variableRef||!result.success)invalid();
      for(const p of result.data)if('ref'in p)refs.push(p.ref);
      continue;
    }
    if(m.variableRef){if(m.variableRef.kind!=='variable')invalid();refs.push(m.variableRef);}
  }
  return refs;
}
export async function prepareRestReferences(endpoint:RestEndpoint,headers:RestHeaderSecret[],mappings:UrlParamMapping[],signal:AbortSignal){
  const refs=refsOf(headers,mappings);
  if(!refs.length)return {mappings,urlSecrets:[] as string[],resolveHeaders:async(_url:URL)=>({headers,secrets:[] as string[]})};
  if(!endpoint.id||!endpoint.userId)invalid();
  const linked=await abortable(prisma.restEndpointStoredValueRef.findMany({where:{userId:endpoint.userId,endpointId:endpoint.id},select:{storedValueId:true}}),signal);
  const ids=new Set(linked.map(r=>r.storedValueId));
  if(refs.some(r=>!ids.has(r.id)))invalid();
  const variables=new Map<string,string>();
  const getVariable=async(ref:ValueRef)=>{
    if(!variables.has(ref.id)){
      try{variables.set(ref.id,(await storedValueStore.resolveValue({userId:endpoint.userId,id:ref.id,kind:'variable',signal})).value);}
      catch{invalid();}
    }
    return variables.get(ref.id)!;
  };
  const urlSecrets=new Map<string,string>();
  // Secrets de query oculta: resolvidos contra a origem configurada do endpoint (HTTPS e autorizada no Secret).
  const getUrlSecret=async(ref:ValueRef)=>{
    if(!urlSecrets.has(ref.id)){
      try{
        const origin=new URL(endpoint.url.replace(/\{[A-Za-z0-9_.-]+\}/g,'param')).origin;
        urlSecrets.set(ref.id,(await storedValueStore.resolveValue({userId:endpoint.userId,id:ref.id,kind:'secret',destinationUrl:origin+'/',signal})).value);
      }catch{invalid();}
    }
    return urlSecrets.get(ref.id)!;
  };
  const resolved:UrlParamMapping[]=[];
  for(const m of mappings){
    if(m.hidden&&m.valueParts){
      let value='';
      for(const p of m.valueParts)value+='literal'in p?p.literal:p.ref.kind==='secret'?await getUrlSecret(p.ref):await getVariable(p.ref);
      resolved.push({...m,defaultValue:value});
      continue;
    }
    if(!m.variableRef){resolved.push(m);continue;}
    const value=await getVariable(m.variableRef);
    if(m.in==='path'&&(!value||value==='.'||value==='..'))invalid();
    resolved.push({...m,defaultValue:value});
  }
  return {mappings:resolved,urlSecrets:[...urlSecrets.values()],resolveHeaders:async(url:URL)=>{
    const result:RestHeaderSecret[]=[];
    const secrets=new Map<string,string>();
    for(const h of headers){
      if(!h.parts){result.push(h);continue;}
      let value='';
      for(const p of h.parts){
        if('literal'in p){value+=p.literal;continue;}
        if(p.ref.kind==='variable'){value+=await getVariable(p.ref);continue;}
        if(!secrets.has(p.ref.id)){
          try{
            const v=await storedValueStore.resolveValue({userId:endpoint.userId,id:p.ref.id,kind:'secret',destinationUrl:url.toString(),signal});
            secrets.set(p.ref.id,v.value);
          }catch{invalid();}
        }
        value+=secrets.get(p.ref.id)!;
      }
      result.push({name:h.name,value,secret:true});
    }
    return {headers:result,secrets:[...secrets.values()]};
  }};
}
