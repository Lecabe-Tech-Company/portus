const { test } = require('node:test');
const assert = require('node:assert/strict');

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || 'a'.repeat(64);
process.env.APP_URL = process.env.APP_URL || 'https://plugway.example.test';

const {
  computeTokenExpiresAt,
  encryptServiceAuthConfig,
  encryptServiceAuthToken,
  extractJsonPath,
  maskRestServiceAuth,
  signServiceOAuthState,
  verifyServiceOAuthState,
} = require('../packages/core/dist/index');

test('extractJsonPath resolves nested objects and array indices while blocking prototype keys', () => {
  const sample = {
    access_token: 'tok_root',
    data: {
      auth: { jwt: 'tok_nested' },
      items: [{ token: 'tok_arr_0' }, { token: 'tok_arr_1' }],
    },
  };

  assert.equal(extractJsonPath(sample, 'access_token'), 'tok_root');
  assert.equal(extractJsonPath(sample, 'data.auth.jwt'), 'tok_nested');
  assert.equal(extractJsonPath(sample, 'data.items[1].token'), 'tok_arr_1');
  assert.equal(extractJsonPath(sample, 'data.missing.key'), undefined);
  assert.equal(extractJsonPath(sample, '__proto__.polluted'), undefined);
  assert.equal(extractJsonPath(sample, 'constructor.prototype'), undefined);
});

test('computeTokenExpiresAt handles expires_in, expires_at (epoch/ISO), JWT exp claim, and fallback TTL', () => {
  const now = 1_750_000_000_000;

  assert.equal(computeTokenExpiresAt({ expires_in: 600 }, 'opaque', 'expires_in', '', 3600, now), now + 600_000);
  assert.equal(computeTokenExpiresAt({ data: { ttl: '120' } }, 'opaque', 'data.ttl', '', 3600, now), now + 120_000);

  const iso = '2030-01-01T00:00:00.000Z';
  assert.equal(computeTokenExpiresAt({ expires_at: iso }, 'opaque', '', 'expires_at', 3600, now), Date.parse(iso));

  const epochSec = Math.floor(now / 1000) + 1800;
  assert.equal(computeTokenExpiresAt({ exp: epochSec }, 'opaque', '', 'exp', 3600, now), epochSec * 1000);

  // JWT com claim `exp` detectada automaticamente quando expiresInPath/expiresAtPath estão vazios
  const jwtExp = Math.floor(now / 1000) + 900;
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: '123', exp: jwtExp })).toString('base64url');
  const fakeJwt = `${header}.${payload}.sig`;
  assert.equal(computeTokenExpiresAt({}, fakeJwt, '', '', 3600, now), jwtExp * 1000);

  // Fallback TTL
  assert.equal(computeTokenExpiresAt({}, 'opaque', '', '', 1800, now), now + 1_800_000);
  assert.equal(computeTokenExpiresAt({}, 'opaque', '', '', 0, now), null);
});

test('signServiceOAuthState / verifyServiceOAuthState validates HMAC integrity and rejects tampered states', () => {
  const state = signServiceOAuthState('svc-123', 'user-456', 'nonce-789');
  const verified = verifyServiceOAuthState(state);
  assert.deepEqual(verified, { serviceId: 'svc-123', userId: 'user-456', nonce: 'nonce-789' });

  // Tampered serviceId
  const tampered = state.replace('svc-123', 'svc-999');
  assert.equal(verifyServiceOAuthState(tampered), null);

  // Malformed
  assert.equal(verifyServiceOAuthState('invalid'), null);
});

test('maskRestServiceAuth never exposes clientSecret, custom secret headers, body secrets, accessToken, or refreshToken', () => {
  const secretClient = 'SUPER_SECRET_CLIENT_VALUE_999';
  const secretAccess = 'ACCESS_TOKEN_SHOULD_NEVER_LEAK_888';
  const secretRefresh = 'REFRESH_TOKEN_SHOULD_NEVER_LEAK_777';
  const secretHeader = 'HEADER_SECRET_NEVER_LEAK_666';
  const secretBody = '{"password":"PASSWORD_NEVER_LEAK_555"}';

  const ccMasked = maskRestServiceAuth({
    authType: 'oauth2_client_credentials',
    authConfig: encryptServiceAuthConfig({
      type: 'oauth2_client_credentials',
      tokenUrl: 'https://auth.example.com/oauth/token',
      clientId: 'cli_public_id',
      clientSecret: secretClient,
      scope: 'read write',
      audience: '',
      clientAuthMethod: 'basic',
      extraParams: {},
      tokenPath: 'access_token',
      expiresInPath: 'expires_in',
      fallbackTtlSec: 3600,
      headerName: 'Authorization',
      tokenPrefix: 'Bearer ',
      refreshMarginSec: 60,
      retryOn401: true,
      retryOn403: false,
    }),
    authToken: encryptServiceAuthToken({
      accessToken: secretAccess,
      refreshToken: secretRefresh,
      obtainedAt: Date.now(),
      expiresAt: Date.now() + 3600_000,
    }),
    authTokenExpiresAt: new Date(Date.now() + 3600_000),
    authStatus: 'active',
    authLastError: null,
    authUpdatedAt: new Date(),
  });

  const ccJson = JSON.stringify(ccMasked);
  assert.ok(!ccJson.includes(secretClient), 'clientSecret must never leak');
  assert.ok(!ccJson.includes(secretAccess), 'accessToken must never leak');
  assert.ok(!ccJson.includes(secretRefresh), 'refreshToken must never leak');
  assert.equal(ccMasked.hasToken, true);
  assert.equal(ccMasked.hasRefreshToken, true);
  assert.equal(ccMasked.config.hasClientSecret, true);
  assert.equal(ccMasked.status, 'active');

  const customMasked = maskRestServiceAuth({
    authType: 'custom_token',
    authConfig: encryptServiceAuthConfig({
      type: 'custom_token',
      source: 'direct',
      tokenUrl: 'https://api.example.com/login',
      method: 'POST',
      headers: [
        { name: 'X-Api-Key', value: secretHeader, secret: true },
        { name: 'X-Public', value: 'visible-val', secret: false },
      ],
      bodyFormat: 'json',
      body: secretBody,
      tokenPath: 'data.token',
      expiresInPath: 'data.expires_in',
      expiresAtPath: '',
      fallbackTtlSec: 1800,
      headerName: 'Authorization',
      tokenPrefix: 'Bearer ',
      refreshMarginSec: 60,
      retryOn401: true,
      retryOn403: true,
    }),
    authToken: null,
    authTokenExpiresAt: null,
    authStatus: 'idle',
    authLastError: null,
    authUpdatedAt: null,
  });

  const customJson = JSON.stringify(customMasked);
  assert.ok(!customJson.includes(secretHeader), 'secret header must never leak');
  assert.ok(!customJson.includes('PASSWORD_NEVER_LEAK_555'), 'direct body secret must never leak');
  assert.ok(customJson.includes('visible-val'), 'non-secret header remains visible');
  assert.equal(customMasked.config.hasBody, true);

  const secretBearer = 'STATIC_BEARER_TOKEN_NEVER_LEAK_444';
  const bearerMasked = maskRestServiceAuth({
    authType: 'bearer_token',
    authConfig: encryptServiceAuthConfig({
      type: 'bearer_token',
      token: secretBearer,
      headerName: 'Authorization',
      tokenPrefix: 'Bearer ',
    }),
    authToken: null,
    authTokenExpiresAt: null,
    authStatus: 'active',
    authLastError: null,
    authUpdatedAt: new Date(),
  });

  const bearerJson = JSON.stringify(bearerMasked);
  assert.ok(!bearerJson.includes(secretBearer), 'bearer token must never leak');
  assert.equal(bearerMasked.type, 'bearer_token');
  assert.equal(bearerMasked.status, 'active');
  assert.equal(bearerMasked.hasToken, true);
  assert.equal(bearerMasked.headerName, 'Authorization');
  assert.equal(bearerMasked.tokenPrefix, 'Bearer ');
  assert.equal(bearerMasked.expiresAt, null);
  assert.equal(bearerMasked.config.hasToken, true);
});

test('parseEndpointHooks safely normalizes pre/post hooks and rejects malformed payloads', () => {
  const { parseEndpointHooks, endpointHooksSchema } = require('../packages/core/dist/index');
  assert.deepEqual(parseEndpointHooks(null), { pre: [], post: [] });
  assert.deepEqual(parseEndpointHooks({ pre: [{ bad: true }] }), { pre: [], post: [] });

  const id1 = '11111111-1111-4111-8111-111111111111';
  const id2 = '22222222-2222-4222-8222-222222222222';
  const valid = endpointHooksSchema.parse({
    pre: [
      {
        id: 'pre-1',
        endpointId: id1,
        label: 'Gerar token',
        onError: 'abort',
        params: { tenant: '{{input.tenantId}}' },
        body: { grant_type: 'client_credentials' },
        extract: [
          {
            fromPath: 'data.access_token',
            target: 'header',
            targetName: 'Authorization',
            prefix: 'Bearer ',
            secret: true,
          },
        ],
      },
    ],
    post: [{ id: 'post-1', endpointId: id2, onError: 'continue' }],
  });
  assert.equal(valid.pre.length, 1);
  assert.equal(valid.pre[0].label, 'Gerar token');
  assert.deepEqual(valid.pre[0].params, { tenant: '{{input.tenantId}}' });
  assert.equal(valid.pre[0].extract.length, 1);
  assert.equal(valid.pre[0].extract[0].fromPath, 'data.access_token');
  assert.equal(valid.pre[0].extract[0].target, 'header');
  assert.equal(valid.pre[0].extract[0].prefix, 'Bearer ');
  assert.equal(valid.post[0].label, '');
  assert.equal(valid.post[0].onError, 'continue');
  assert.deepEqual(valid.post[0].extract, []);
});


test('custom endpoint token fetch and renewal carry only the owning instance headers', async t => {
  const net = require('../packages/core/dist/net');
  const pinned = require('../packages/core/dist/pinned-http');
  const { prisma, encryptEndpointHeaders, resolveServiceAuthHeader, refreshServiceAuthToken } = require('../packages/core/dist/index');

  const keys = { a: 'fixture-shop-key-a', b: 'fixture-shop-key-b' };
  const services = new Map();
  const endpoints = new Map();
  for (const [shop, basePath] of [['a', '/v1'], ['b', '/conta-b/v1']]) {
    services.set(`svc-${shop}`, {
      id: `svc-${shop}`, userId: 'owner', definitionId: 'definition', baseUrl: `https://example.test${basePath}`,
      instanceHeaders: encryptEndpointHeaders([
        { name: 'X-Shared-Key', value: keys[shop], secret: true },
        { name: 'X-Plugway-Omie-App-Secret', value: 'fixture-omie-secret', secret: true },
        { name: 'Proxy-Authorization', value: 'fixture-proxy-secret', secret: true },
        { name: 'accept', value: 'application/vnd.fixture+json', secret: true },
      ]),
      authType: 'custom_token', authToken: null,
      authConfig: encryptServiceAuthConfig({
        type: 'custom_token', source: 'endpoint', authEndpointId: `login-${shop}`, method: 'POST', headers: [],
        bodyFormat: 'json', body: '', requestBody: '{"grant":"fixture"}', tokenPath: 'token', expiresInPath: 'ttl', expiresAtPath: '',
        fallbackTtlSec: 3600, headerName: 'Authorization', tokenPrefix: 'Bearer ', refreshMarginSec: 60,
        retryOn401: true, retryOn403: false,
      }),
    });
    endpoints.set(`login-${shop}`, {
      id: `login-${shop}`, userId: 'owner', serviceId: `svc-${shop}`, useServiceAuth: true, method: 'POST',
      url: `https://example.test${basePath}/login`, urlParams: [],
      headers: encryptEndpointHeaders([
        { name: 'x-shared-key', value: 'endpoint-placeholder', secret: false },
        { name: 'X-Trace', value: 'from-endpoint', secret: false },
      ]),
    });
  }
  const find = rows => async ({ where }) => {
    const row = rows.get(where.id);
    return row && row.userId === where.userId ? { ...row } : null;
  };
  // Os delegates do Prisma são proxies sem métodos próprios; t.mock.method não os alcança.
  t.mock.property(prisma, 'restEndpoint', { findFirst: find(endpoints) });
  t.mock.property(prisma, 'restService', {
    findFirst: find(services),
    update: async ({ where, data }) => Object.assign(services.get(where.id), data),
  });
  t.mock.method(net, 'assertPublicUrl', async raw => new URL(raw));

  let respond = headers => Response.json({ token: `token-for-${headers.get('x-shared-key')}`, ttl: 600 });
  const dispatch = t.mock.method(pinned, 'pinnedHttpRequest', async (_url, options) => respond(new Headers(options.headers)));
  const lastHeaders = () => new Headers(dispatch.mock.calls.at(-1).arguments[1].headers);

  const obtained = await Promise.all(['a', 'b'].map(shop => resolveServiceAuthHeader(`svc-${shop}`, 'owner')));
  assert.deepEqual(obtained.map(auth => auth.headerValue), [`Bearer token-for-${keys.a}`, `Bearer token-for-${keys.b}`]);
  assert.equal(lastHeaders().get('x-trace'), 'from-endpoint');
  assert.equal(lastHeaders().get('content-type'), 'application/json');
  assert.equal(lastHeaders().get('x-plugway-omie-app-secret'), null);
  assert.equal(lastHeaders().get('proxy-authorization'), null);
  assert.equal(lastHeaders().get('accept'), 'application/vnd.fixture+json');

  for (const shop of ['a', 'b']) {
    const renewed = await resolveServiceAuthHeader(`svc-${shop}`, 'owner', { forceRefresh: true });
    assert.equal(renewed.fromCache, false);
    assert.equal(lastHeaders().get('x-shared-key'), keys[shop]);
    assert.equal(String(dispatch.mock.calls.at(-1).arguments[0]), endpoints.get(`login-${shop}`).url);
  }
  assert.equal(dispatch.mock.callCount(), 4);

  respond = headers => Response.json({ error: headers.get('x-shared-key') }, { status: 401 });
  await assert.rejects(refreshServiceAuthToken('svc-a', 'owner'), error => !error.message.includes(keys.a) && error.message.includes('401'));
  assert.ok(!services.get('svc-a').authLastError.includes(keys.a));

  // As lojas dividem a mesma origem: só o caminho base separa uma da outra.
  respond = () => new Response(null, { status: 307, headers: { location: '/conta-b/v1/login' } });
  await assert.rejects(refreshServiceAuthToken('svc-a', 'owner'), { code: 'AUTH_URL_INVALID' });
  assert.equal(dispatch.mock.callCount(), 6);
  const loginA = endpoints.get('login-a');
  const ownUrl = loginA.url;
  loginA.url = endpoints.get('login-b').url;
  await assert.rejects(refreshServiceAuthToken('svc-a', 'owner'), { code: 'AUTH_URL_INVALID' });
  assert.equal(dispatch.mock.callCount(), 6);

  respond = () => Response.json({ token: 'fixture-token', ttl: 600 });
  loginA.url = ownUrl;
  for (const change of [{ useServiceAuth: false }, { useServiceAuth: true, serviceId: 'svc-b' }]) {
    Object.assign(loginA, change);
    await refreshServiceAuthToken('svc-a', 'owner');
    assert.equal(lastHeaders().get('x-shared-key'), 'endpoint-placeholder');
    assert.equal(lastHeaders().get('accept'), 'application/json');
  }
});
