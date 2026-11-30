import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { checkServerIdentity } from 'node:tls';
import { isIP } from 'node:net';
import { Readable, pipeline, type Transform } from 'node:stream';
import { createGunzip, createInflate, createBrotliDecompress } from 'node:zlib';
import { NetworkPolicyError, resolvePublicDestination } from './net';
import { abortable } from './rest-safety';

export function isSensitiveHeader(name: string): boolean {
  return /^(authorization|proxy-authorization|cookie|cookie2|x-api-key|api-key|x-auth-token|x-access-token|x-token|x-csrf-token)$/i.test(name);
}

export function assertCredentialTransport(url: URL, sensitive: boolean, local: boolean) {
  if (sensitive && url.protocol !== 'https:' && !local) {
    throw new NetworkPolicyError('HTTPS_REQUIRED', 'Credenciais exigem HTTPS');
  }
}

/** Redirects are intentionally same-origin only, including without credentials. */
export function assertRedirectOrigin(current: URL, next: URL) {
  if (current.protocol === 'https:' && next.protocol !== 'https:') {
    throw new NetworkPolicyError('REDIRECT_DOWNGRADE', 'Redirecionamento para protocolo inseguro');
  }
  if (current.origin !== next.origin) {
    throw new NetworkPolicyError('REDIRECT_ORIGIN_DENIED', 'Redirecionamento para outra origem não permitido');
  }
}

type PinnedRequestOptions = {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal: AbortSignal;
  sensitive: boolean;
  onDispatch?: () => void;
};

/**
 * No implicit DNS, proxy, redirect or retry: connect directly to the validated IP.
 * Host, TLS SNI and certificate verification use the original URL hostname.
 * The resolver parameter is a test seam only; production callers use the default.
 */
export async function pinnedHttpRequest(
  url: URL, options: PinnedRequestOptions, resolve = resolvePublicDestination,
): Promise<Response> {
  options.signal.throwIfAborted();
  const target = await abortable(resolve(url.toString()), options.signal);
  options.signal.throwIfAborted();
  if (process.env.NODE_ENV === 'test' && process.env.PLUGWAY_TEST_DISPOSABLE === '1' && !target.local) {
    throw new NetworkPolicyError('DESTINATION_DENIED', 'Teste permite somente socket loopback');
  }
  assertCredentialTransport(url, options.sensitive, target.local);
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const headers = new Headers(options.headers);
  headers.set('host', url.host);
  if (!headers.has('accept-encoding')) headers.set('accept-encoding', 'gzip, deflate, br');
  if (!headers.has('user-agent')) headers.set('user-agent', 'node');
  if (options.body !== undefined) headers.set('content-length', String(Buffer.byteLength(options.body)));
  const tls = url.protocol === 'https:';
  const send = tls ? httpsRequest : httpRequest;
  return new Promise<Response>((resolveResponse, reject) => {
    options.onDispatch?.();
    const req = send({
      protocol: url.protocol, hostname: target.address, family: target.family,
      port: Number(url.port || (tls ? 443 : 80)), path: url.pathname + url.search,
      method: options.method, headers: Object.fromEntries(headers.entries()),
      // A literal IP plus explicit family already avoids DNS and family selection.
      agent: false, signal: options.signal,
      ...(tls ? {
        servername: isIP(hostname) ? '' : hostname,
        rejectUnauthorized: true,
        checkServerIdentity: (_name: string, cert: Parameters<typeof checkServerIdentity>[1]) =>
          checkServerIdentity(hostname, cert),
      } : {}),
    }, incoming => {
      try {
        const status = incoming.statusCode ?? 500;
        const responseHeaders = new Headers();
        for (let i = 0; i < incoming.rawHeaders.length; i += 2) {
          responseHeaders.append(incoming.rawHeaders[i], incoming.rawHeaders[i + 1]);
        }
        if (options.method === 'HEAD' || [204, 205, 304].includes(status)) {
          incoming.destroy();
          resolveResponse(new Response(null, { status, headers: responseHeaders }));
          return;
        }
        const encodings = (responseHeaders.get('content-encoding') ?? '').split(',')
          .map(value => value.trim().toLowerCase()).filter(value => value && value !== 'identity');
        const decoders: Transform[] = [];
        for (const encoding of encodings.reverse()) {
          if (encoding === 'gzip' || encoding === 'x-gzip') decoders.push(createGunzip());
          else if (encoding === 'deflate') decoders.push(createInflate());
          else if (encoding === 'br') decoders.push(createBrotliDecompress());
          else throw new NetworkPolicyError('ENCODING_UNSUPPORTED', 'Codificação de resposta não suportada');
        }
        const stream = decoders.at(-1) ?? incoming;
        if (decoders.length) pipeline([incoming, ...decoders], () => undefined);
        resolveResponse(new Response(Readable.toWeb(stream) as unknown as ReadableStream<Uint8Array>, {
          status, headers: responseHeaders,
        }));
      } catch (error) {
        incoming.destroy();
        reject(error);
      }
    });
    req.on('error', reject);
    req.end(options.body);
  });
}
