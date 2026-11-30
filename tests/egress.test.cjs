const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const https = require('node:https');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { gzipSync } = require('node:zlib');

assert.equal(process.env.PLUGWAY_TEST_DISPOSABLE, '1');
assert.equal(process.env.NODE_ENV, 'test');
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
delete process.env.ALLOW_PRIVATE_UPSTREAMS;
const net = require('../packages/core/dist/net');
const { pinnedHttpRequest, assertRedirectOrigin, assertCredentialTransport } = require('../packages/core/dist/pinned-http');
const core = require('../packages/core/dist/rest');
const code = expected => error => error?.code === expected;
const synthetic = 'test-only-' + randomBytes(16).toString('hex');
const requests = [];
let target, source, origin, targetOrigin;
async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}
async function close(server) {
  if (!server) return;
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
}
before(async () => {
  target = http.createServer((req, res) => {
    requests.push({ host: req.headers.host, address: req.socket.localAddress, target: true });
    res.end('target');
  });
  targetOrigin = await listen(target);
  source = http.createServer((req, res) => {
    requests.push({ host: req.headers.host, address: req.socket.localAddress, source: true, protected: req.headers['x-fixture-token'] });
    if (req.url === '/cross') { res.writeHead(302, { location: targetOrigin + '/target' }).end('redirect'); return; }
    if (req.url === '/private') { res.writeHead(302, { location: 'http://169.254.169.254/' }).end('redirect'); return; }
    if (req.url === '/loop') { res.writeHead(302, { location: '/loop' }).end('redirect'); return; }
    if (req.url === '/same') { res.writeHead(302, { location: '/ok' }).end('redirect'); return; }
    if (req.url === '/gzip') { res.writeHead(200, { 'content-type': 'application/json', 'content-encoding': 'gzip' }); res.end(gzipSync('{"ok":true}')); return; }
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
  });
  origin = await listen(source);
});
after(async () => {
  await close(source);
  await close(target);
  delete process.env.ALLOW_PRIVATE_UPSTREAMS;
});
function endpoint(route, headers = []) {
  return { slug: 'e1-fixture', method: 'GET', enabled: true, url: origin + route, headers: core.encryptEndpointHeaders(headers), urlParams: [], inputSchema: null, timeoutMs: 5000 };
}
function allowLocal() { process.env.ALLOW_PRIVATE_UPSTREAMS = '1'; }
function strict() { delete process.env.ALLOW_PRIVATE_UPSTREAMS; }

test('T05 malformed authority, credentials, fragments, controls and host template', async () => {
  strict();
  for (const url of [
    'http://user:pass@example.test/', 'https://example.test/#', 'https://example.test/#fragment',
    'https://{host}/', 'https:///example.test', 'ftp://example.test', 'https://example.test/\\path',
    'https://exa\tmple.test/', 'https://@example.test/',
  ]) await assert.rejects(net.resolvePublicDestination(url, async () => { assert.fail('unexpected DNS'); }), code('URL_INVALID'));
});
test('T06 special IPv4/IPv6 and alternate literal encodings denied', async () => {
  strict();
  for (const ip of [
    '0.0.0.0','10.0.0.1','100.64.0.1','127.0.0.1','169.254.169.254','172.16.0.1','192.168.0.1',
    '192.0.0.1','192.0.2.1','192.88.99.1','198.18.0.1','198.51.100.1','203.0.113.1','224.0.0.1','255.255.255.255',
    '::','::1','0:0:0:0:0:0:0:1','::ffff:127.0.0.1','::ffff:7f00:1','fc00::1','fe80::1','ff00::1',
    '64:ff9b::7f00:1','2001:db8::1','2002:7f00:1::','3fff::1',
  ]) {
    assert.ok(net.isPrivateIp(ip), ip);
    await assert.rejects(net.resolvePublicDestination('http://' + (ip.includes(':') ? '['+ip+']' : ip) + '/'), code('DESTINATION_DENIED'));
  }
  for (const url of ['http://2130706433/','http://0x7f000001/','http://0177.0.0.1/']) {
    await assert.rejects(net.resolvePublicDestination(url), code('DESTINATION_DENIED'));
  }
  assert.equal(net.isPrivateIp('8.8.8.8'), false);
  assert.equal(net.isPrivateIp('2606:4700:4700::1111'), false);
});
test('T07 mixed DNS, invalid family and unresolved denied; public set selected', async () => {
  strict();
  const raw = 'https://fixture.test/';
  await assert.rejects(net.resolvePublicDestination(raw, async () => [{ address:'8.8.8.8',family:4 },{ address:'127.0.0.1',family:4 }]), code('DESTINATION_DENIED'));
  await assert.rejects(net.resolvePublicDestination(raw, async () => [{ address:'::1',family:6 },{ address:'2606:4700:4700::1111',family:6 }]), code('DESTINATION_DENIED'));
  await assert.rejects(net.resolvePublicDestination(raw, async () => [{ address:'8.8.8.8',family:6 }]), code('DESTINATION_DENIED'));
  await assert.rejects(net.resolvePublicDestination(raw, async () => []), code('DNS_UNRESOLVED'));
  const r = await net.resolvePublicDestination(raw, async () => [{ address:'8.8.8.8',family:4 }]);
  assert.equal(r.address, '8.8.8.8'); // no actual public socket
});
test('T08 pin approved socket, preserve Host, no subsequent resolver call', async () => {
  allowLocal();
  let calls = 0;
  const url = new URL(origin.replace('127.0.0.1','fixture.test') + '/ok');
  const resolve = raw => net.resolvePublicDestination(raw, async hostname => {
    assert.equal(hostname,'fixture.test');
    calls++;
    return [{ address: calls === 1 ? '127.0.0.1' : '127.0.0.2', family:4 }];
  });
  const r = await pinnedHttpRequest(url, { method:'GET', headers:{}, signal:AbortSignal.timeout(3000), sensitive:false }, resolve);
  assert.deepEqual(await r.json(), {ok:true});
  assert.equal(calls,1);
  assert.equal(requests.at(-1).host,url.host);
  assert.equal(requests.at(-1).address,'127.0.0.1');
});
test('T09 custom protected header cross-origin redirect blocked, no target hit', async () => {
  allowLocal();
  const count = requests.filter(r=>r.target).length;
  await assert.rejects(core.executeRestEndpoint(endpoint('/cross',[{name:'X-Fixture-Token',value:synthetic,secret:true}]),{}),code('REDIRECT_ORIGIN_DENIED'));
  assert.equal(requests.filter(r=>r.target).length,count);
  assert.ok(requests.at(-1).protected === synthetic);
  await assert.rejects(core.executeRestEndpoint(endpoint('/cross'),{}),code('REDIRECT_ORIGIN_DENIED'));
  assert.equal(requests.filter(r=>r.target).length,count);
});
test('T10 same-origin redirect allowed; private, downgrade and redirect limit blocked', async () => {
  allowLocal();
  assert.equal((await core.executeRestEndpoint(endpoint('/same'),{})).ok,true);
  await assert.rejects(core.executeRestEndpoint(endpoint('/private'),{}),code('REDIRECT_ORIGIN_DENIED'));
  assert.throws(()=>assertRedirectOrigin(new URL('https://fixture.test'),new URL('http://fixture.test')),code('REDIRECT_DOWNGRADE'));
  const before=requests.length;
  await assert.rejects(core.executeRestEndpoint(endpoint('/loop'),{}),code('REDIRECT_LIMIT'));
  assert.equal(requests.length-before,6);
});
test('HTTPS required for credential transport, and loopback bypass fail closed in production', async () => {
  strict();
  assert.throws(()=>assertCredentialTransport(new URL('http://fixture.test'),true,false),code('HTTPS_REQUIRED'));
  const count=requests.length;
  await assert.rejects(core.executeRestEndpoint(endpoint('/ok'),{}),code('DESTINATION_DENIED'));
  assert.equal(requests.length,count);
  const child=spawnSync(process.execPath,['-e',"require('./packages/core/dist/net')"],{cwd:path.resolve(__dirname,'..'),env:{...process.env,NODE_ENV:'production',ALLOW_PRIVATE_UPSTREAMS:'1'},encoding:'utf8'});
  assert.notEqual(child.status,0);
  assert.match(child.stderr,/ALLOW_PRIVATE_UPSTREAMS proibido/);
});
test('headers duplicate by casing rejected before request, proxy authorization blocked', async () => {
  allowLocal();
  const count=requests.length;
  await assert.rejects(core.executeRestEndpoint(endpoint('/ok'),{headers:{'X-Test':'a','x-test':'b'}}),/duplicado/);
  await assert.rejects(core.executeRestEndpoint(endpoint('/ok',[{name:'X-Test',value:'a',secret:false},{name:'x-test',value:'b',secret:false}]),{}),/duplicado/);
  assert.equal(requests.length,count);
  const merged=core.mergeEndpointHeaders([{name:'Authorization',value:synthetic,secret:false}],{authorization:'override','Proxy-Authorization':'blocked'});
  assert.ok(merged.Authorization===synthetic);
  assert.equal(Object.keys(merged).some(k=>k.toLowerCase()==='proxy-authorization'),false);
});
test('compressed HTTP response remains compatible', async () => {
  allowLocal();
  assert.deepEqual((await core.executeRestEndpoint(endpoint('/gzip'),{})).body,{ok:true});
});
test('TLS verifies original DNS identity, preserves SNI and rejects mismatch before HTTP', {timeout:15000}, async () => {
  allowLocal();
  const dir=mkdtempSync(path.join(tmpdir(),'plugway-tls-'));
  let server;
  try {
    const key=path.join(dir,'key.pem'), cert=path.join(dir,'cert.pem');
    const openssl=spawnSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=fixture.test','-addext','subjectAltName=DNS:fixture.test','-keyout',key,'-out',cert],{encoding:'utf8'});
    assert.equal(openssl.status,0,'openssl fixture generation failed');
    const hits=[];
    server=https.createServer({key:readFileSync(key),cert:readFileSync(cert)},(req,res)=>{
      hits.push({host:req.headers.host,sni:req.socket.servername});
      res.end('tls-ok');
    });
    const local=await listen(server);
    const port=new URL(local).port;
    const script=`
      const assert=require('node:assert/strict');
      const {pinnedHttpRequest}=require('./packages/core/dist/pinned-http');
      const {resolvePublicDestination}=require('./packages/core/dist/net');
      const resolve=raw=>resolvePublicDestination(raw,async()=>[{address:'127.0.0.1',family:4}]);
      const call=name=>pinnedHttpRequest(new URL('https://'+name+':'+process.argv[1]+'/'),{method:'GET',headers:{},signal:AbortSignal.timeout(3000),sensitive:true},resolve);
      (async()=>{assert.equal(await (await call('fixture.test')).text(),'tls-ok');await assert.rejects(call('wrong.test'),e=>e.code==='ERR_TLS_CERT_ALTNAME_INVALID');})().catch(e=>{console.error(e);process.exitCode=1;});
    `;
    const child=spawn(process.execPath,['-e',script,port],{cwd:path.resolve(__dirname,'..'),env:{...process.env,NODE_EXTRA_CA_CERTS:cert},stdio:['ignore','ignore','pipe']});
    let err=''; child.stderr.on('data',d=>{err+=d;});
    const [exit]=await once(child,'exit');
    assert.equal(exit,0,err);
    assert.deepEqual(hits,[{host:'fixture.test:'+port,sni:'fixture.test'}]);
  } finally { await close(server);rmSync(dir,{recursive:true,force:true}); }
});
