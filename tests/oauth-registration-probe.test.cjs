const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || randomBytes(32).toString('hex');

const {
  classifyOAuthRegistration,
  oauthProviderGuide,
  probeOAuthRegistration,
} = require('../packages/core/dist/oauth-registration.js');
const { withProviderAuthorizationParams } = require('../packages/core/dist/upstream-oauth.js');

const CIMD = 'https://plugway.lecabe.com.br/api/oauth/upstream/client-metadata.json';

function json(body) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

function mockServer(asMetadata, prm = {}) {
  return async (input) => {
    const u = String(input);
    if (u.includes('/.well-known/oauth-protected-resource')) {
      return json({ resource: 'https://calendar.example.test/mcp', authorization_servers: ['https://accounts.google.com'], ...prm });
    }
    if (u.includes('/.well-known/oauth-authorization-server') || u.includes('/.well-known/openid-configuration')) {
      return json(asMetadata);
    }
    return new Response('not found', { status: 404 });
  };
}

const GOOGLE_AS = {
  issuer: 'https://accounts.google.com',
  authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
  token_endpoint: 'https://oauth2.googleapis.com/token',
  response_types_supported: ['code'],
  code_challenge_methods_supported: ['S256'],
};

test('classifyOAuthRegistration prefers CIMD, then DCR, else manual', () => {
  assert.equal(classifyOAuthRegistration(undefined, true), 'unknown');
  assert.equal(classifyOAuthRegistration({ client_id_metadata_document_supported: true }, true), 'cimd');
  assert.equal(classifyOAuthRegistration({ client_id_metadata_document_supported: true }, false), 'manual');
  assert.equal(
    classifyOAuthRegistration({ client_id_metadata_document_supported: true, registration_endpoint: 'https://x/reg' }, false),
    'dcr',
  );
  assert.equal(classifyOAuthRegistration({ registration_endpoint: 'https://x/reg' }, true), 'dcr');
  assert.equal(classifyOAuthRegistration({ issuer: 'https://accounts.google.com' }, true), 'manual');
});

test('Google Calendar style server (no CIMD, no DCR) is detected as manual with a Google guide', async () => {
  const probe = await probeOAuthRegistration('https://calendar.example.test/mcp', {
    fetchFn: mockServer(GOOGLE_AS, { scopes_supported: ['https://www.googleapis.com/auth/calendar'] }),
    cimdUrl: CIMD,
  });
  assert.equal(probe.mode, 'manual');
  assert.equal(probe.issuer, 'https://accounts.google.com');
  assert.equal(probe.guide?.id, 'google');
  assert.equal(probe.guide?.requiresSecret, true);
  assert.deepEqual(probe.scopesSupported, ['https://www.googleapis.com/auth/calendar']);
});

test('CIMD-capable server (ElevenLabs style) is automatic', async () => {
  const probe = await probeOAuthRegistration('https://api.example-mcp.test/v1/mcp', {
    fetchFn: mockServer(
      { ...GOOGLE_AS, issuer: 'https://auth.example-mcp.test', client_id_metadata_document_supported: true },
      { authorization_servers: ['https://auth.example-mcp.test'] },
    ),
    cimdUrl: CIMD,
  });
  assert.equal(probe.mode, 'cimd');
  assert.equal(probe.guide, null);
});

test('discovery failure never throws and returns unknown', async () => {
  const probe = await probeOAuthRegistration('https://down.example.test/mcp', {
    fetchFn: async () => {
      throw new Error('fetch failed');
    },
    cimdUrl: CIMD,
  });
  assert.equal(probe.mode, 'unknown');
});

test('oauthProviderGuide matches known providers by host only', () => {
  assert.equal(oauthProviderGuide('https://accounts.google.com')?.id, 'google');
  assert.equal(oauthProviderGuide(null, 'https://github.com/login/oauth')?.id, 'github');
  assert.equal(oauthProviderGuide('https://login.microsoftonline.com/common/v2.0')?.id, 'microsoft');
  assert.equal(oauthProviderGuide('https://evil.com/accounts.google.com'), null);
  assert.equal(oauthProviderGuide('https://accounts.google.com.evil.com'), null);
});

test('Google authorization URL asks for offline access so refresh tokens are issued', () => {
  const g = withProviderAuthorizationParams(new URL('https://accounts.google.com/o/oauth2/v2/auth?client_id=x'));
  assert.equal(g.searchParams.get('access_type'), 'offline');
  assert.equal(g.searchParams.get('prompt'), 'consent');
  const other = withProviderAuthorizationParams(new URL('https://auth.example.test/authorize?client_id=x'));
  assert.equal(other.searchParams.has('access_type'), false);
});
