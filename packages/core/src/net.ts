import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const V4_BLOCK: [number, number][] = [
  [0x00000000, 8], [0x0a000000, 8], [0x64400000, 10], [0x7f000000, 8],
  [0xa9fe0000, 16], [0xac100000, 12], [0xc0000000, 24], [0xc0000200, 24], [0xc01fc400, 24], [0xc034c100, 24],
  [0xc0586300, 24], [0xc0a80000, 16], [0xc0af3000, 24], [0xc6120000, 15], [0xc6336400, 24],
  [0xcb007100, 24], [0xe0000000, 4], [0xf0000000, 4],
];

function v4ToInt(ip: string) {
  return ip.split('.').reduce((acc, o) => (acc << 8) + Number(o), 0) >>> 0;
}

/** Conservative global-unicast allow policy; invalid and scoped addresses are denied. */
export function isPrivateIp(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) {
    const n = v4ToInt(ip);
    return V4_BLOCK.some(([net, bits]) => (n & (~0 << (32 - bits))) >>> 0 === net);
  }
  if (family !== 6 || ip.includes('%')) return true;
  // WHATWG normalizes alternate IPv6 spellings; mapped IPv4 is outside 2000::/3.
  const canonical = new URL('http://[' + ip + ']/').hostname.slice(1, -1);
  const [first, second] = canonical.split(':').map(part => parseInt(part || '0', 16));
  if (first < 0x2000 || first > 0x3fff) return true;
  // Special protocol assignments, documentation, 6to4, AS112 direct delegation,
  // and documentation prefix 3fff::/20 (conservatively deny whole first hextet).
  return (first === 0x2001 && (second <= 0x1ff || second === 0xdb8))
    || first === 0x2002 || first === 0x3fff
    || canonical === '2620:4f:8000::' || canonical.startsWith('2620:4f:8000:');
}

export function isLoopbackIp(ip: string): boolean {
  if (isIP(ip) === 4) return ip.startsWith('127.');
  return isIP(ip) === 6 && !ip.includes('%')
    && new URL('http://[' + ip + ']/').hostname === '[::1]';
}

export function localUpstreamsAllowed(): boolean {
  if (process.env.ALLOW_PRIVATE_UPSTREAMS !== '1') return false;
  if (process.env.NODE_ENV === 'development') return true;
  if (process.env.NODE_ENV === 'test' && process.env.PLUGWAY_TEST_DISPOSABLE === '1') return true;
  throw new Error('ALLOW_PRIVATE_UPSTREAMS proibido fora de desenvolvimento/teste isolado');
}

// Fail fast in API/MCP processes importing core, including production startup.
localUpstreamsAllowed();

export class NetworkPolicyError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

export function parsePublicUrl(raw: string): URL {
  if (/[\\\u0000-\u0020\u007f]/.test(raw) || raw.includes('#')) {
    throw new NetworkPolicyError('URL_INVALID', 'URL contém caracteres proibidos ou fragmento');
  }
  // Avoid WHATWG accepting malformed authority by silently repairing slash counts.
  if (!/^https?:\/\/[^/?#]+/i.test(raw)) throw new NetworkPolicyError('URL_INVALID', 'Use http:// ou https://');
  const authority = raw.slice(raw.indexOf('://') + 3).split(/[/?#]/, 1)[0];
  if (/[{}@]/.test(authority)) throw new NetworkPolicyError('URL_INVALID', 'Authority inválida ou contém credencial');
  let url: URL;
  try { url = new URL(raw); } catch { throw new NetworkPolicyError('URL_INVALID', 'URL inválida'); }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new NetworkPolicyError('URL_INVALID', 'Use http:// ou https://');
  if (url.username || url.password || !url.hostname) throw new NetworkPolicyError('URL_INVALID', 'URL não pode conter usuário/senha');
  return url;
}

type Address = { address: string; family: number };
type ResolveAll = (hostname: string) => Promise<Address[]>;
const systemResolve: ResolveAll = hostname => lookup(hostname, { all: true });
export type ResolvedDestination = { url: URL; address: string; family: 4 | 6; local: boolean };

/** Resolve all records once and authorize the entire set before selecting a socket address. */
export async function resolvePublicDestination(raw: string, resolve: ResolveAll = systemResolve): Promise<ResolvedDestination> {
  const url = parsePublicUrl(raw);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const localAllowed = localUpstreamsAllowed();
  const literal = isIP(host);
  // In disposable test processes, actual resolver must never query a public hostname.
  if (localAllowed && process.env.NODE_ENV === 'test' && resolve === systemResolve
      && !isLoopbackIp(host) && host !== 'localhost') {
    throw new NetworkPolicyError('DESTINATION_DENIED', 'Teste permite somente loopback');
  }
  const addrs = literal ? [{ address: host, family: literal }] : await resolve(host).catch(() => []);
  if (!addrs.length) throw new NetworkPolicyError('DNS_UNRESOLVED', 'Host não resolve');
  if (addrs.some(a => isIP(a.address) !== a.family || (a.family !== 4 && a.family !== 6))) {
    throw new NetworkPolicyError('DESTINATION_DENIED', 'Endereço inválido não permitido');
  }
  const local = localAllowed && addrs.every(a => isLoopbackIp(a.address));
  if (!local && (addrs.some(a => isPrivateIp(a.address)) || (localAllowed && process.env.NODE_ENV === 'test'))) {
    throw new NetworkPolicyError('DESTINATION_DENIED', 'Endereço interno ou especial não permitido');
  }
  return { url, address: addrs[0].address, family: addrs[0].family as 4 | 6, local };
}

/** Shared URL policy. Only REST uses the socket-pinning transport in E1-01. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  return (await resolvePublicDestination(raw)).url;
}
