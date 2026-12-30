import type { RestEndpointDetail, UrlParamMapping } from '@/lib/types';

export type EditableParam = UrlParamMapping & { detected?: boolean };

export const paramKey = (param: UrlParamMapping) => param.sourceKey?.trim() || param.name;

/** Parâmetros que a pessoa preenche: os mapeados sem variável protegida, mais os marcadores {x} da URL que faltarem. */
export function editableParams(endpoint: RestEndpointDetail): EditableParam[] {
  const params: EditableParam[] = endpoint.urlParams.filter((param) => !param.variableName && !param.hidden);
  const known = new Set(endpoint.urlParams.map((param) => param.name));
  for (const [, name] of endpoint.url.split('?')[0].matchAll(/\{([A-Za-z0-9_.-]+)\}/g)) {
    if (known.has(name)) continue;
    known.add(name);
    params.push({ name, in: 'path', sourceKey: '', type: 'string', description: '', required: true, defaultValue: '', detected: true });
  }
  return params;
}

function typed(param: EditableParam, value: string) {
  if (param.type === 'integer' || param.type === 'number') return Number(value);
  if (param.type === 'boolean') return value === 'true';
  return value;
}

/** Separa os valores preenchidos em caminho e query, já no tipo que a API espera. */
export function requestValues(params: EditableParam[], values: Record<string, string>) {
  const pathParams: Record<string, unknown> = {};
  const query: Record<string, unknown> = {};
  for (const param of params) {
    const key = paramKey(param);
    const raw = (values[key] ?? param.defaultValue ?? '').trim();
    if (!raw) continue;
    if (param.in === 'path') pathParams[key] = typed(param, raw);
    else query[key] = param.multiple ? raw.split(',').map((item) => typed(param, item.trim())).filter((item) => item !== '') : typed(param, raw);
  }
  return { ...(Object.keys(pathParams).length ? { pathParams } : {}), ...(Object.keys(query).length ? { query } : {}) };
}

/** Corpo de exemplo a partir do formato declarado, para não começar do zero. */
export function sampleBody(schema: Record<string, unknown> | null) {
  if (!schema) return '';
  const properties = (schema.properties ?? {}) as Record<string, Record<string, unknown>>;
  const blank: Record<string, unknown> = { number: 0, integer: 0, boolean: false, array: [], object: {} };
  const sample = Object.fromEntries(Object.entries(properties).map(([key, definition]) => {
    const type = Array.isArray(definition?.type) ? definition.type[0] : definition?.type;
    const options = Array.isArray(definition?.enum) ? definition.enum : [];
    return [key, definition?.default ?? options[0] ?? blank[String(type)] ?? ''];
  }));
  return JSON.stringify(sample, null, 2);
}
