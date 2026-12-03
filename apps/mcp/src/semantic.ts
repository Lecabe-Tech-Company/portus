import { createHash } from 'node:crypto';
import type { CachedTool } from '@plugway/core';

/*
 * Busca por sentido para o list_mcp_tools.
 * Modelo de embeddings multilíngue rodando local (ONNX, CPU): "somar números" acha "add",
 * pt-BR acha tools descritas em inglês. Nada sai do servidor.
 *
 * Falha segura: se o modelo não carregar (sem rede para baixar, pouca memória...),
 * `embedder()` devolve null e o hub usa só a busca por palavra-chave.
 */
const MODEL = process.env.EMBEDDING_MODEL ?? 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
/** Modelos E5 esperam prefixos diferentes para busca e documento. */
const E5 = /e5/i.test(MODEL);
export const queryText = (q: string) => (E5 ? `query: ${q}` : q);
const DISABLED = process.env.SEMANTIC_SEARCH === 'off';

type Embed = (texts: string[]) => Promise<Float32Array[]>;

let loading: Promise<Embed | null> | undefined;
let ready: Embed | null = null;

async function load(): Promise<Embed | null> {
  try {
    const { pipeline, env } = await import('@huggingface/transformers');
    if (process.env.MODEL_CACHE_DIR) env.cacheDir = process.env.MODEL_CACHE_DIR;
    const extractor = await pipeline('feature-extraction', MODEL, { dtype: 'q8' });
    const embed: Embed = async (texts) => {
      const out = await extractor(texts, { pooling: 'mean', normalize: true });
      const dim = out.dims[out.dims.length - 1];
      const data = out.data as Float32Array;
      return texts.map((_, i) => data.slice(i * dim, (i + 1) * dim));
    };
    console.log(`[semantic] modelo ${MODEL} pronto`);
    return embed;
  } catch (err) {
    console.error('[semantic] busca por sentido desligada:', err instanceof Error ? err.message : err);
    return null;
  }
}

/** Começa a carregar no boot, sem bloquear o servidor. */
export function warmup() {
  if (DISABLED || loading) return;
  loading = load().then((e) => (ready = e));
}

/** Embedder pronto, ou null enquanto carrega/se falhou (nunca bloqueia uma chamada). */
export function embedder(): Embed | null {
  warmup();
  return ready;
}

// Cache por conteúdo da tool: muda nome/descrição, recalcula. Limite simples para não crescer sem fim.
const cache = new Map<string, Float32Array>();
const MAX_CACHE = 20_000;

export function toolText(mcpName: string, t: CachedTool) {
  const desc = (t.description ?? '').replace(/\s+/g, ' ').slice(0, 600);
  return `${E5 ? 'passage: ' : ''}${t.name.replace(/[_-]+/g, ' ')} (${mcpName}): ${desc}`;
}

export async function toolVectors(embed: Embed, texts: string[]): Promise<Float32Array[]> {
  const keys = texts.map((t) => createHash('sha1').update(t).digest('base64'));
  const missing = [...new Set(keys.filter((k) => !cache.has(k)))];
  if (missing.length) {
    const byKey = new Map(keys.map((k, i) => [k, texts[i]]));
    for (let i = 0; i < missing.length; i += 32) {
      const chunk = missing.slice(i, i + 32);
      const vecs = await embed(chunk.map((k) => byKey.get(k)!));
      chunk.forEach((k, j) => cache.set(k, vecs[j]));
    }
    // Descarta os mais antigos (ordem de inserção do Map), nunca os vetores desta chamada.
    const inUse = new Set(keys);
    for (const k of cache.keys()) {
      if (cache.size <= MAX_CACHE) break;
      if (!inUse.has(k)) cache.delete(k);
    }
  }
  return keys.map((k) => cache.get(k)!);
}

export function cosine(a: Float32Array, b: Float32Array) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s; // vetores já normalizados
}
