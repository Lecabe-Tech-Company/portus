import { Braces, LockKeyhole, type LucideIcon } from 'lucide-react';
import type { StoredValueMetadata } from '@/lib/types';

export type ValueKind = StoredValueMetadata['kind'];

export const KIND: Record<ValueKind, { label: string; group: string; icon: LucideIcon; hint: string }> = {
  secret: { label: 'Segredo', group: 'secrets', icon: LockKeyhole, hint: 'Para senhas, tokens e chaves. Fica cifrado e não aparece de novo.' },
  variable: { label: 'Variável', group: 'variables', icon: Braces, hint: 'Para dados comuns, como endereços e limites. O valor fica visível.' },
};

/** Texto que o endpoint usa no lugar do valor. */
export const reference = (kind: ValueKind, name: string) => `{{${KIND[kind].group}.${name}}}`;

export interface ValueDraft { kind: ValueKind; name: string; value: string; origins: string; description: string }

const NAME_RULE = /^[A-Z][A-Z0-9_]{0,63}$/;
const LOOKS_SECRET = /(SENHA|SECRET|TOKEN|API_?KEY|PASSWORD|CREDENCIAL|CHAVE)/;

export const splitOrigins = (text: string) => text.split(/[\n,]/).map((line) => line.trim()).filter(Boolean);
export const toName = (text: string) => text.toUpperCase().replace(/[\s-]+/g, '_');
export const looksSecret = (name: string) => LOOKS_SECRET.test(name);

function isOrigin(text: string) {
  try {
    const url = new URL(text);
    return url.protocol === 'https:' && url.origin === text.replace(/\/$/, '').toLowerCase();
  } catch {
    return false;
  }
}

/** Mesmas regras do servidor, ditas antes do envio e no campo certo. */
export function validate(draft: ValueDraft, editing: boolean, taken: ReadonlySet<string>): Partial<Record<keyof ValueDraft, string>> {
  const errors: Partial<Record<keyof ValueDraft, string>> = {};
  if (!editing && !NAME_RULE.test(draft.name)) errors.name = 'Comece com letra e use só letras sem acento, números e _.';
  else if (!editing && taken.has(draft.name)) errors.name = 'Já existe um valor com esse nome.';
  if (draft.kind === 'variable') return errors;
  if (!editing && !draft.value.trim()) errors.value = 'Cole o valor do segredo.';
  const origins = splitOrigins(draft.origins);
  if (!origins.length) errors.origins = 'Informe pelo menos um endereço.';
  else if (!origins.every(isOrigin)) errors.origins = 'Use só o começo do endereço, como https://api.exemplo.com.';
  return errors;
}
