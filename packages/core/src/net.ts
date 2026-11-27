import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const V4_BLOCK: [number, number][] = [
  // [rede, bits] em inteiro
  [0x00000000, 8], [0x0a000000, 8], [0x64400000, 10], [0x7f000000, 8], [0xa9fe0000, 16],
  [0xac100000, 12], [0xc0a80000, 16], [0xe0000000, 4], [0xf0000000, 4],
];

function v4ToInt(ip: string) {
  return ip.split('.').reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
}

export function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 4) {
    const n = v4ToInt(ip);
    return V4_BLOCK.some(([net, bits]) => (n & (~0 << (32 - bits))) >>> 0 === net);
  }
  const lower = ip.toLowerCase();
  if (lower.startsWith('::ffff:')) return isPrivateIp(lower.slice(7));
  return lower === '::' || lower === '::1' || /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower) || lower.startsWith('ff');
}

/** Anti-SSRF (SPEC §9.3): URL http(s) que não resolve para IP interno. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('URL inválida');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Use http:// ou https://');
  if (url.username || url.password) throw new Error('URL não pode conter usuário/senha');
  if (process.env.ALLOW_PRIVATE_UPSTREAMS === '1') return url;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw new Error('Host não resolve');
  if (addrs.some((a) => isPrivateIp(a.address))) throw new Error('Endereço interno não permitido');
  return url;
}
