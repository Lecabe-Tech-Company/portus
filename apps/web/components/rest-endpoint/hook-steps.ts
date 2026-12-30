import type { EndpointHookExtract, EndpointHookStep } from '@/lib/types';

export interface EditableHookStep extends EndpointHookStep {
  /** Texto JSON editável do corpo da chamada auxiliar (convertido no envio). */
  bodyText?: string;
}

export const EMPTY_EXTRACT: EndpointHookExtract = { fromPath: '', target: 'header', targetName: '', prefix: '', secret: true };
export const TOKEN_EXTRACT: EndpointHookExtract = { fromPath: 'access_token', target: 'header', targetName: 'Authorization', prefix: 'Bearer ', secret: true };

export function toEditableHooks(steps: EndpointHookStep[] | undefined): EditableHookStep[] {
  return (steps ?? []).map((step) => ({
    ...step,
    params: step.params ?? {},
    extract: step.extract ?? [],
    bodyText: step.body !== undefined ? JSON.stringify(step.body, null, 2) : '',
  }));
}

function parseBody(step: EditableHookStep): unknown {
  const text = step.bodyText?.trim();
  if (!text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`O corpo da etapa "${step.label || 'chamada auxiliar'}" não é um JSON válido.`);
  }
}

export function serializeEditableHooks(steps: EditableHookStep[]): EndpointHookStep[] {
  return steps.filter((step) => step.endpointId).map((step) => {
    const body = parseBody(step);
    return {
      id: step.id,
      endpointId: step.endpointId,
      label: step.label?.trim() ?? '',
      onError: step.onError,
      params: Object.fromEntries(Object.entries(step.params ?? {}).filter(([key]) => key.trim()).map(([key, value]) => [key.trim(), value])),
      ...(body !== undefined ? { body } : {}),
      extract: (step.extract ?? []).filter((item) => item.fromPath.trim() && item.targetName.trim()).map((item) => ({
        fromPath: item.fromPath.trim(), target: item.target, targetName: item.targetName.trim(), prefix: item.prefix ?? '', secret: item.secret ?? true,
      })),
    };
  });
}
