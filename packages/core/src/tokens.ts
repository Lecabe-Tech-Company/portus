import { countTokens as o200k } from 'gpt-tokenizer/encoding/o200k_base';

/** Acima disso a contagem exata custa CPU demais por chamada: usa a estimativa. */
const EXACT_MAX_CHARS = 200_000;

/**
 * Tokens de um texto que transita pelo hub (o que o agente envia ou recebe).
 * Tokenizer o200k (família GPT-4o): referência estável para comparar MCPs e tools;
 * outros modelos (ex.: Claude) contam um pouco diferente, a ordem de grandeza é a mesma.
 */
export function countTokens(text: string): number {
  if (!text) return 0;
  if (text.length > EXACT_MAX_CHARS) return estimateTokens(text.length);
  try {
    return o200k(text);
  } catch {
    return estimateTokens(text.length);
  }
}

/** Estimativa por tamanho (~4 bytes por token). Usada em registros antigos sem contagem. */
export function estimateTokens(bytes: number): number {
  return Math.ceil(bytes / 4);
}

/** Texto que o agente de fato recebe de um resultado de tool (conteúdo textual + estruturado). */
export function resultText(result: { content?: { type: string; text?: string }[]; structuredContent?: unknown }): string {
  const parts = (result.content ?? []).map((c) => (c.type === 'text' ? (c.text ?? '') : JSON.stringify(c)));
  if (result.structuredContent) parts.push(JSON.stringify(result.structuredContent));
  return parts.join('\n');
}
