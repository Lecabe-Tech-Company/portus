const { test } = require('node:test');
const assert = require('node:assert/strict');

const {
  validateConnectorLogoDataUrl,
  connectorLogoSchema,
  MAX_LOGO_BYTES,
} = require('../packages/core/dist/logo.js');

const b64 = (buf) => buf.toString('base64');

test('accepts valid PNG, JPEG/JPG, WebP, AVIF and SVG connector logos', () => {
  // 1x1 transparent PNG
  const pngBuf = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex',
  );
  const pngOut = validateConnectorLogoDataUrl(`data:image/png;base64,${b64(pngBuf)}`);
  assert.ok(pngOut.startsWith('data:image/png;base64,'));

  // Minimal JPEG header + EOI
  const jpgBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
  const jpgOut = validateConnectorLogoDataUrl(`data:image/jpg;base64,${b64(jpgBuf)}`);
  assert.ok(jpgOut.startsWith('data:image/jpeg;base64,'));
  assert.equal(connectorLogoSchema.parse(`data:image/jpeg;base64,${b64(jpgBuf)}`), jpgOut);

  // Minimal RIFF....WEBP
  const webpBuf = Buffer.concat([
    Buffer.from('RIFF', 'ascii'),
    Buffer.from([0x14, 0x00, 0x00, 0x00]),
    Buffer.from('WEBP', 'ascii'),
    Buffer.from('VP8 ', 'ascii'),
    Buffer.from([0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]),
  ]);
  const webpOut = validateConnectorLogoDataUrl(`data:image/webp;base64,${b64(webpBuf)}`);
  assert.ok(webpOut.startsWith('data:image/webp;base64,'));

  // Minimal ISO BMFF AVIF ftyp box (majorBrand = mif1, compatible brand = avif)
  const avifBuf = Buffer.alloc(24);
  avifBuf.writeUInt32BE(24, 0);
  avifBuf.write('ftyp', 4, 'ascii');
  avifBuf.write('mif1', 8, 'ascii');
  avifBuf.writeUInt32BE(0, 12);
  avifBuf.write('miaf', 16, 'ascii');
  avifBuf.write('avif', 20, 'ascii');
  const avifOut = validateConnectorLogoDataUrl(`data:image/avif;base64,${b64(avifBuf)}`);
  assert.ok(avifOut.startsWith('data:image/avif;base64,'));

  // Clean inline SVG
  const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#0F3D3A"/></svg>', 'utf8');
  const svgOut = validateConnectorLogoDataUrl(`data:image/svg+xml;base64,${b64(svgBuf)}`);
  assert.ok(svgOut.startsWith('data:image/svg+xml;base64,'));
});

test('rejects unsupported MIME types, spoofed magic bytes, and oversized files', () => {
  assert.throws(
    () => validateConnectorLogoDataUrl('data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'),
    /Formato de imagem inválido/,
  );

  // Spoofed PNG containing HTML
  const htmlAsPng = `data:image/png;base64,${b64(Buffer.from('<html><script>alert(1)</script></html>'))}`;
  assert.throws(() => validateConnectorLogoDataUrl(htmlAsPng), /PNG válido/);

  // Spoofed AVIF with wrong brand (mp42 instead of avif/avis)
  const fakeAvif = Buffer.alloc(20);
  fakeAvif.writeUInt32BE(20, 0);
  fakeAvif.write('ftyp', 4, 'ascii');
  fakeAvif.write('mp42', 8, 'ascii');
  fakeAvif.write('isom', 16, 'ascii');
  assert.throws(() => validateConnectorLogoDataUrl(`data:image/avif;base64,${b64(fakeAvif)}`), /AVIF válido/);

  // Oversized PNG > 512 KiB
  const bigPng = Buffer.alloc(MAX_LOGO_BYTES + 10);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bigPng);
  assert.throws(() => validateConnectorLogoDataUrl(`data:image/png;base64,${b64(bigPng)}`), /muito grande/);
});

test('rejects unsafe SVG payloads (script, event handlers, foreignObject, XXE, external href)', () => {
  const unsafeSvgs = [
    '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect width="10" height="10"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><body xmlns="http://www.w3.org/1999/xhtml">hi</body></foreignObject></svg>',
    '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg>&xxe;</svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><image href="https://evil.example/track.png"/></svg>',
    '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect width="10" height="10"/></a></svg>',
  ];
  for (const svg of unsafeSvgs) {
    assert.throws(
      () => validateConnectorLogoDataUrl(`data:image/svg+xml;base64,${b64(Buffer.from(svg, 'utf8'))}`),
      /não permitidas|inválido/i,
    );
  }
});

test('resolveConnectorLogoInput fetches and normalizes PNG, SVG and redirects from URLs and rejects unsafe/oversized/HTML payloads', async () => {
  const http = require('node:http');
  const { resolveConnectorLogoInput, fetchConnectorLogoFromUrl } = require('../packages/core/dist/logo.js');

  const pngBuf = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
    'hex',
  );
  const svgBuf = Buffer.from(
    '<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16"/></svg>',
    'utf8',
  );
  const unsafeSvgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'utf8');
  const htmlWithSvg = Buffer.from('<!DOCTYPE html><html><body><svg><rect width="1" height="1"/></svg></body></html>', 'utf8');
  const bigPng = Buffer.alloc(MAX_LOGO_BYTES + 16);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bigPng);

  const srv = http.createServer((req, res) => {
    if (req.url === '/logo.png') {
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(pngBuf);
      return;
    }
    if (req.url === '/redirect-logo') {
      res.writeHead(302, { location: '/logo.png' });
      res.end();
      return;
    }
    if (req.url === '/logo.svg') {
      res.writeHead(200, { 'content-type': 'application/octet-stream' });
      res.end(svgBuf);
      return;
    }
    if (req.url === '/evil.svg') {
      res.writeHead(200, { 'content-type': 'image/svg+xml' });
      res.end(unsafeSvgBuf);
      return;
    }
    if (req.url === '/page.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(htmlWithSvg);
      return;
    }
    if (req.url === '/huge.png') {
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(bigPng);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });

  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${srv.address().port}`;

  const prevEnv = {
    NODE_ENV: process.env.NODE_ENV,
    PLUGWAY_TEST_DISPOSABLE: process.env.PLUGWAY_TEST_DISPOSABLE,
    ALLOW_PRIVATE_UPSTREAMS: process.env.ALLOW_PRIVATE_UPSTREAMS,
  };

  try {
    // Without ALLOW_PRIVATE_UPSTREAMS, loopback is rejected (SSRF protection).
    delete process.env.ALLOW_PRIVATE_UPSTREAMS;
    await assert.rejects(() => fetchConnectorLogoFromUrl(`${origin}/logo.png`), /Endereço interno|não permitido/i);

    process.env.NODE_ENV = 'test';
    process.env.PLUGWAY_TEST_DISPOSABLE = '1';
    process.env.ALLOW_PRIVATE_UPSTREAMS = '1';

    const pngDataUrl = await resolveConnectorLogoInput(`${origin}/logo.png`);
    assert.equal(pngDataUrl, `data:image/png;base64,${b64(pngBuf)}`);

    const redirectedDataUrl = await resolveConnectorLogoInput(`${origin}/redirect-logo`);
    assert.equal(redirectedDataUrl, `data:image/png;base64,${b64(pngBuf)}`);

    const svgDataUrl = await resolveConnectorLogoInput(`${origin}/logo.svg`);
    assert.equal(svgDataUrl, `data:image/svg+xml;base64,${b64(svgBuf)}`);

    // Still accepts data URI directly
    const directDataUrl = await resolveConnectorLogoInput(`data:image/png;base64,${b64(pngBuf)}`);
    assert.equal(directDataUrl, `data:image/png;base64,${b64(pngBuf)}`);

    await assert.rejects(() => resolveConnectorLogoInput(`${origin}/evil.svg`), /não permitidas/i);
    await assert.rejects(() => resolveConnectorLogoInput(`${origin}/page.html`), /não suportado/i);
    await assert.rejects(() => resolveConnectorLogoInput(`${origin}/huge.png`), /muito grande/i);
    await assert.rejects(() => resolveConnectorLogoInput(`${origin}/missing.png`), /HTTP 404/);
    await assert.rejects(() => resolveConnectorLogoInput('ftp://example.com/logo.png'), /Logo inválido/);
  } finally {
    srv.close();
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

