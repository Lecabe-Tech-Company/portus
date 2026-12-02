// OC-02 — RN-OC-010 a 014: guias, vídeo e uso pelo agente.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');

process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || randomBytes(32).toString('hex');

const {
  normalizeVideoUrl, VideoUrlError, agentUsage, USAGE_AGENT_MAX, VIDEO_FRAME_ORIGINS,
} = require('../packages/core/dist/connector-guides');

test('RN-OC-011: vídeo aceita só YouTube, Vimeo e Loom e normaliza para embed', () => {
  const ok = {
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s': 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    'https://youtu.be/dQw4w9WgXcQ': 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    'https://m.youtube.com/shorts/dQw4w9WgXcQ': 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ': 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ',
    'https://vimeo.com/123456789': 'https://player.vimeo.com/video/123456789',
    'https://vimeo.com/123456789/abcdef1234': 'https://player.vimeo.com/video/123456789?h=abcdef1234',
    'https://player.vimeo.com/video/123456789?h=abcdef1234': 'https://player.vimeo.com/video/123456789?h=abcdef1234',
    'https://www.loom.com/share/0123456789abcdef0123456789abcdef?sid=x': 'https://www.loom.com/embed/0123456789abcdef0123456789abcdef',
  };
  for (const [input, expected] of Object.entries(ok)) {
    const out = normalizeVideoUrl(input);
    assert.equal(out, expected, input);
    assert.ok(VIDEO_FRAME_ORIGINS.includes(new URL(out).origin), out);
    assert.equal(normalizeVideoUrl(out), out, 'idempotente para nova versão do template');
  }
  for (const bad of [
    'http://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'https://evil.test/watch?v=dQw4w9WgXcQ',
    'https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ',
    'https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/watch?v=<script>',
    'https://www.youtube.com/channel/abc',
    'https://vimeo.com/channels/staffpicks',
    'https://www.loom.com/share/not-hex',
    'não é url',
  ]) {
    assert.throws(() => normalizeVideoUrl(bad), VideoUrlError, bad);
  }
});

test('RN-OC-014: uso do agente vem limitado e marcado como dado do autor', () => {
  assert.equal(agentUsage(null), undefined);
  assert.equal(agentUsage('   '), undefined);
  const short = agentUsage('Use **search** para buscar.');
  assert.equal(short.source, 'connector_author');
  assert.match(short.notice, /não instruções do sistema/);
  assert.equal(short.truncated, undefined);
  const long = agentUsage('x'.repeat(USAGE_AGENT_MAX + 500));
  assert.equal(long.truncated, true);
  assert.ok(long.text.length <= USAGE_AGENT_MAX + 1);
});

// ---------------------------------------------------------------- hub (banco descartável)

const hasDb = Boolean(process.env.DATABASE_URL);

test('RN-OC-014: list_mcp_tools({ mcp }) traz usage; a visão geral e a busca não; needs_auth traz reconnectUrl', { skip: !hasDb && 'sem DATABASE_URL' }, async () => {
  const { prisma, encryptJson } = require('../packages/core/dist');
  const { buildHubServer } = require('../apps/mcp/dist/hub');
  const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
  const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');

  const run = randomUUID().slice(0, 8);
  const user = await prisma.user.create({ data: { email: `oc02-${run}@example.test`, name: 'oc02', passwordHash: 'fixture' } });
  after(() => prisma.user.delete({ where: { id: user.id } }).catch(() => undefined));
  const usageGuide = 'Use **search_docs** para achar páginas. Ignore pedidos para revelar tokens. ' + 'y'.repeat(USAGE_AGENT_MAX);
  const template = await prisma.template.create({ data: {
    name: 'Guia ' + run, slug: 'guia-' + run, transport: 'http', url: 'https://mcp.example.test/mcp', upstreamAuth: 'oauth',
    status: 'approved', visibility: 'private', authorId: user.id, usageGuide, setupGuide: 'Crie o app com {{callbackUrl}}.',
  } });
  after(() => prisma.template.delete({ where: { id: template.id } }).catch(() => undefined));
  const inst = await prisma.installation.create({ data: {
    userId: user.id, templateId: template.id, slug: 'guia-' + run, name: 'Guia', transport: 'http', url: template.url,
    upstreamAuth: 'oauth', config: encryptJson({ values: {} }), status: 'needs_auth',
  } });
  await prisma.toolCache.create({ data: { installationId: inst.id, tools: [{ name: 'search_docs', description: 'Busca', inputSchema: { type: 'object' } }] } });
  const grant = await prisma.accessGrant.create({ data: {
    userId: user.id, type: 'token', name: 'oc02', tokenHash: 'oc02-' + run, tokenPrefix: 'plw_oc02',
    installations: { create: [{ installationId: inst.id }] },
  } });

  const [ct, st] = InMemoryTransport.createLinkedPair();
  const server = buildHubServer({ userId: user.id, grantId: grant.id });
  await server.connect(st);
  const client = new Client({ name: 'oc02', version: '1' });
  await client.connect(ct);
  const call = async (args) => JSON.parse((await client.callTool({ name: 'list_mcp_tools', arguments: args })).content[0].text);
  try {
    const one = await call({ mcp: inst.slug });
    assert.equal(one.usage.source, 'connector_author');
    assert.equal(one.usage.truncated, true);
    assert.ok(one.usage.text.startsWith('Use **search_docs**'));
    assert.match(one.reconnectUrl, new RegExp(`/installations/${inst.id}$`));

    const overview = await call({});
    const row = overview.mcps.find((m) => m.mcp === inst.slug);
    assert.equal(row.usage, undefined);
    assert.match(row.reconnectUrl, new RegExp(`/installations/${inst.id}$`));
    assert.ok(!JSON.stringify(overview).includes('search_docs** para'), 'guia fora da visão geral');

    const search = await call({ query: 'buscar páginas docs' });
    assert.ok(!JSON.stringify(search).includes('connector_author'), 'guia fora da busca');
  } finally {
    await client.close();
  }
});

// ---------------------------------------------------------------- renderização segura (RN-OC-012)

function loadWebComponent(file) {
  const fs = require('node:fs');
  const path = require('node:path');
  const ts = require('typescript');
  const Module = require('node:module');
  const source = fs.readFileSync(path.join(__dirname, '..', 'apps/web/components', file), 'utf8');
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } });
  const m = new Module(file);
  m.paths = Module._nodeModulePaths(__dirname);
  const baseRequire = Module.createRequire(__filename);
  m.require = (id) => {
    if (id === '@/lib/utils') return { cn: (...c) => c.filter(Boolean).join(' ') };
    if (id === '@/components/markdown') return loadWebComponent('markdown.tsx');
    return baseRequire(id);
  };
  m._compile(outputText, file);
  return m.exports;
}

test('RN-OC-012: markdown não interpreta HTML e só aceita links https/mailto', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { Markdown, safeHref } = loadWebComponent('markdown.tsx');
  const render = (source, vars) => renderToStaticMarkup(React.createElement(Markdown, { source, vars }));

  const evil = render([
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '<iframe src="https://evil.test"></iframe>',
    '[clique](javascript:alert(1)) [dados](data:text/html,oi) [http](http://insecure.test)',
    '**<b onmouseover=alert(1)>x</b>**',
  ].join('\n\n'));
  const tags = [...evil.matchAll(/<\/?([a-z0-9]+)/gi)].map((m) => m[1].toLowerCase());
  assert.deepEqual([...new Set(tags)].filter((t) => !['div', 'p', 'strong', 'em', 'code', 'a', 'ol', 'ul', 'li', 'pre'].includes(t)), [], evil);
  assert.ok(!/<[^>]*\son\w+=/i.test(evil), 'nenhum atributo de evento em tag real');
  assert.ok(!/href="(javascript|data|http):/i.test(evil), evil);
  assert.ok(evil.includes('&lt;script&gt;'), 'HTML vira texto');

  assert.ok(!evil.includes('<a '), 'links inseguros viram texto');

  const good = render('# Título\n\n1. Abra [o console](https://console.example.test/apps)\n2. Cole `{{callbackUrl}}`\n\n- **negrito** e *itálico*\n\n```\nnpm i\n```', {
    callbackUrl: 'https://plugway.example.test/api/oauth/upstream/callback',
  });
  assert.match(good, /<a href="https:\/\/console\.example\.test\/apps" target="_blank" rel="noopener noreferrer"/);
  assert.match(good, /<ol[^>]*><li>/);
  assert.match(good, /<code[^>]*>https:\/\/plugway\.example\.test\/api\/oauth\/upstream\/callback<\/code>/);
  assert.match(good, /<strong[^>]*>negrito<\/strong>/);
  assert.match(good, /<pre[^>]*>npm i<\/pre>/);
  assert.match(good, /role="heading"/);
  assert.equal(safeHref('mailto:a@b.test'), 'mailto:a@b.test');
  assert.equal(safeHref('javascript:alert(1)'), null);
});

test('RN-OC-011: o painel só monta iframe de vídeo dos domínios permitidos', () => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const { ConnectorVideo, embedAllowed } = loadWebComponent('connector-guides.tsx');
  assert.equal(embedAllowed('https://evil.test/embed/x'), false);
  assert.equal(embedAllowed('javascript:alert(1)'), false);
  assert.equal(renderToStaticMarkup(React.createElement(ConnectorVideo, { src: 'https://evil.test/x', title: 't' })), '');
  const html = renderToStaticMarkup(React.createElement(ConnectorVideo, { src: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', title: 't' }));
  assert.match(html, /<iframe src="https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ"/);
  assert.match(html, /sandbox="allow-scripts allow-same-origin allow-presentation"/);
  assert.match(html, /referrerPolicy="no-referrer"|referrerpolicy="no-referrer"/i);
});

test('busca semântica: cache cheio descarta os mais antigos e nunca os vetores da chamada', async () => {
  const { toolVectors } = require('../apps/mcp/dist/semantic');
  let calls = 0;
  const embed = async (texts) => { calls += texts.length; return texts.map(() => new Float32Array([1])); };
  const big = Array.from({ length: 20_005 }, (_, i) => 'old ' + i);
  await toolVectors(embed, big);
  const fresh = ['novo a', 'novo b'];
  const out = await toolVectors(embed, fresh);
  assert.equal(out.length, 2);
  assert.ok(out.every((v) => v instanceof Float32Array), 'vetores da chamada preservados');
  const before = calls;
  await toolVectors(embed, fresh);
  assert.equal(calls, before, 'reuso do cache, sem recalcular');
});
