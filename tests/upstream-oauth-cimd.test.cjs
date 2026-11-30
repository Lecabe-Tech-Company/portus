const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || randomBytes(32).toString('hex');

const { auth } = require('@modelcontextprotocol/sdk/client/auth.js');
const {
  UPSTREAM_CALLBACK_PATH,
  UPSTREAM_CLIENT_METADATA_PATH,
  upstreamClientMetadataDocument,
  upstreamClientMetadataUrl,
} = require('../packages/core/dist/upstream-oauth.js');

test('upstreamClientMetadataUrl only enables CIMD for HTTPS origins and normalizes trailing slashes', () => {
  assert.equal(
    upstreamClientMetadataUrl('https://plugway.lecabe.com.br/'),
    `https://plugway.lecabe.com.br${UPSTREAM_CLIENT_METADATA_PATH}`,
  );
  assert.equal(
    upstreamClientMetadataUrl('https://plugway.lecabe.com.br'),
    `https://plugway.lecabe.com.br${UPSTREAM_CLIENT_METADATA_PATH}`,
  );
  assert.equal(upstreamClientMetadataUrl('http://localhost:3000'), undefined);
});

test('upstreamClientMetadataDocument matches MCP CIMD specification', () => {
  const doc = upstreamClientMetadataDocument('https://plugway.lecabe.com.br/');
  assert.deepEqual(doc, {
    client_id: `https://plugway.lecabe.com.br${UPSTREAM_CLIENT_METADATA_PATH}`,
    client_name: 'Plugway',
    client_uri: 'https://plugway.lecabe.com.br',
    redirect_uris: [`https://plugway.lecabe.com.br${UPSTREAM_CALLBACK_PATH}`],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  });
});

test('MCP SDK auth() succeeds via CIMD against a server without DCR (e.g. ElevenLabs)', async () => {
  const metadataUrl = upstreamClientMetadataUrl('https://plugway.lecabe.com.br');
  assert.ok(metadataUrl);

  // Mock fetch simulating an MCP server like https://api.elevenlabs.io/v1/mcp:
  // advertises client_id_metadata_document_supported=true and NO registration_endpoint.
  const fetchFn = async (input) => {
    const u = typeof input === 'string' ? input : input.toString();
    if (u.includes('/.well-known/oauth-protected-resource')) {
      return new Response(
        JSON.stringify({
          resource: 'https://api.example-mcp.test/v1/mcp',
          authorization_servers: ['https://auth.example-mcp.test'],
          scopes_supported: ['read', 'write'],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    if (u.includes('/.well-known/oauth-authorization-server')) {
      return new Response(
        JSON.stringify({
          issuer: 'https://auth.example-mcp.test',
          authorization_endpoint: 'https://auth.example-mcp.test/oauth/authorize',
          token_endpoint: 'https://auth.example-mcp.test/oauth/token',
          response_types_supported: ['code'],
          code_challenge_methods_supported: ['S256'],
          client_id_metadata_document_supported: true,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response('not found', { status: 404 });
  };

  function makeProvider(withCimd) {
    let savedClient;
    let savedVerifier;
    let redirectedTo;
    return {
      get redirectedTo() {
        return redirectedTo;
      },
      get savedClient() {
        return savedClient;
      },
      redirectUrl: `https://plugway.lecabe.com.br${UPSTREAM_CALLBACK_PATH}`,
      ...(withCimd ? { clientMetadataUrl: metadataUrl } : {}),
      clientMetadata: {
        client_name: 'Plugway',
        client_uri: 'https://plugway.lecabe.com.br',
        redirect_uris: [`https://plugway.lecabe.com.br${UPSTREAM_CALLBACK_PATH}`],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: 'none',
      },
      state: () => 'signed-state-token',
      clientInformation: async () => savedClient,
      saveClientInformation: async (info) => {
        savedClient = info;
      },
      tokens: async () => undefined,
      saveTokens: async () => undefined,
      redirectToAuthorization: (url) => {
        redirectedTo = url;
      },
      saveCodeVerifier: async (v) => {
        savedVerifier = v;
      },
      codeVerifier: async () => savedVerifier,
    };
  }

  // Without CIMD, the exact error from ElevenLabs is thrown.
  const withoutCimd = makeProvider(false);
  await assert.rejects(
    () => auth(withoutCimd, { serverUrl: 'https://api.example-mcp.test/v1/mcp', fetchFn }),
    /does not support dynamic client registration/,
  );

  // With Plugway's CIMD clientMetadataUrl, auth() succeeds and builds the authorization URL!
  const withCimd = makeProvider(true);
  const res = await auth(withCimd, { serverUrl: 'https://api.example-mcp.test/v1/mcp', fetchFn });
  assert.equal(res, 'REDIRECT');
  assert.ok(withCimd.redirectedTo instanceof URL);
  assert.equal(withCimd.redirectedTo.origin, 'https://auth.example-mcp.test');
  assert.equal(withCimd.redirectedTo.searchParams.get('client_id'), metadataUrl);
  assert.equal(
    withCimd.redirectedTo.searchParams.get('redirect_uri'),
    `https://plugway.lecabe.com.br${UPSTREAM_CALLBACK_PATH}`,
  );
  assert.equal(withCimd.savedClient?.client_id, metadataUrl);
});
