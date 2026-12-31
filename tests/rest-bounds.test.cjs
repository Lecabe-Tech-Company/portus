const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { gzipSync } = require('node:zlib');

assert.equal(process.env.PLUGWAY_TEST_DISPOSABLE,'1');
assert.equal(process.env.NODE_ENV,'test');
process.env.ALLOW_PRIVATE_UPSTREAMS='1';
process.env.ENCRYPTION_KEY=randomBytes(32).toString('hex');
const core=require('../packages/core/dist/rest');
const {pinnedHttpRequest}=require('../packages/core/dist/pinned-http');
const {resolvePublicDestination}=require('../packages/core/dist/net');
const sentinel='fixture-only-'+randomBytes(20).toString('hex');
const hits=[];
// WAV de uns 3 minutos: em Base64 passa de 11 MB.
const speech=Buffer.alloc(8_600_000,3);
let server, origin, slowClosed=false;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const code=expected=>err=>err.code===expected;
before(async()=>{
  server=http.createServer((req,res)=>{
    hits.push(req.url);
    req.resume();
    const json=body=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify(body));};
    if(req.url==='/slow'){
      res.writeHead(200,{'content-type':'application/json'});
      res.write('{"slow":"');
      const timer=setInterval(()=>res.write('x'),100);
      res.on('close',()=>{clearInterval(timer);slowClosed=true;});
      return;
    }
    if(req.url==='/hop1'||req.url==='/hop2'){
      const timer=setTimeout(()=>{res.writeHead(302,{location:req.url==='/hop1'?'/hop2':'/ok'}).end();},650);
      res.on('close',()=>clearTimeout(timer)); return;
    }
    if(req.url==='/huge'||req.url==='/compressed'){
      const bytes=Buffer.alloc(2*1024*1024+1,120);
      res.writeHead(200,req.url==='/compressed'?{'content-encoding':'gzip'}:{});
      res.end(req.url==='/compressed'?gzipSync(bytes):bytes);return;
    }
    if(req.url==='/speech')return json({id:'x',steps:[{type:'model_output',content:[{type:'audio',mime_type:'audio/wav',data:speech.toString('base64')}]}]});
    if(req.url==='/mp3'){res.writeHead(200,{'content-type':'audio/mpeg'});res.end(speech);return;}
    if(req.url==='/leaky')return json({data:Buffer.concat([Buffer.alloc(40001),Buffer.from(sentinel)]).toString('base64')});
    if(req.url==='/echo')return json({token:req.headers.authorization,custom:req.headers['x-fixture-token']});
    if(req.url==='/encoded')return json({encoded:Buffer.from(sentinel).toString('base64')});
    if(req.url==='/error'){
      res.writeHead(503,{'content-type':'application/json'});res.end(JSON.stringify({error:sentinel}));return;
    }
    if(req.url==='/reflect-url'){
      res.writeHead(302,{location:'/ok?value='+sentinel});res.end();return;
    }
    json({ok:true});
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  origin='http://127.0.0.1:'+server.address().port;
});
after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});
function ep(route,overrides={}){
  return {slug:'fixture',method:'GET',enabled:true,url:origin+route,headers:core.encryptEndpointHeaders([]),urlParams:[],inputSchema:null,outputSchema:null,timeoutMs:1000,responsePolicy:'metadata_only',...overrides};
}
function credential(){return core.encryptEndpointHeaders([{name:'Authorization',value:'Bearer '+sentinel,secret:true}]);}
test('T11 deadline includes response stream and closes socket',async()=>{
  const start=performance.now();
  await assert.rejects(core.executeRestEndpoint(ep('/slow',{method:'POST'}),{body:{x:1}}),e=>e.code==='REST_TIMEOUT'&&e.outcomeUnknown===true);
  assert.ok(performance.now()-start<1450);
  for(let i=0;i<20&&!slowClosed;i++)await delay(20);
  assert.ok(slowClosed);
});
test('T11 deadline not renewed per redirect',async()=>{
  const count=hits.length,start=performance.now();
  await assert.rejects(core.executeRestEndpoint(ep('/hop1'),{}),code('REST_TIMEOUT'));
  assert.ok(performance.now()-start<1450);
  assert.deepEqual(hits.slice(count),['/hop1','/hop2']);
});
test('T11 abort late DNS and never dispatch a socket',async()=>{
  const count=hits.length,start=performance.now();
  const url=new URL(origin.replace('127.0.0.1','fixture.test')+'/ok');
  let dispatch=false;
  const resolver=raw=>resolvePublicDestination(raw,async()=>{await delay(200);return [{address:'127.0.0.1',family:4}];});
  await assert.rejects(pinnedHttpRequest(url,{method:'GET',headers:{},sensitive:false,signal:AbortSignal.timeout(50),onDispatch:()=>{dispatch=true;}},resolver),e=>e.name==='TimeoutError');
  assert.ok(performance.now()-start<180);
  await delay(230);assert.equal(dispatch,false);assert.equal(hits.length,count);
});
test('T11 parent cancellation before send and during body',async()=>{
  const count=hits.length;
  const c=new AbortController();c.abort();
  await assert.rejects(core.executeRestEndpoint(ep('/ok'),{},c.signal),code('REST_CANCELLED'));
  assert.equal(hits.length,count);
  const active=new AbortController();const t=setTimeout(()=>active.abort(),80);
  try{await assert.rejects(core.executeRestEndpoint(ep('/slow'),{},active.signal),code('REST_CANCELLED'));}finally{clearTimeout(t);}
});
test('T11 oversized request, headers, params, schema and nesting before I/O',async()=>{
  const count=hits.length;
  const deep=Array.from({length:40}).reduce(x=>({x}),{});
  for(const [endpoint,input] of [
    [ep('/ok',{method:'POST'}),{body:'x'.repeat(1024*1024+1)}],
    [ep('/ok'),{headers:Object.fromEntries(Array.from({length:31},(_,i)=>['X-H'+i,'x']))}],
    [ep('/ok'),{headers:{'X-Test':'é'.repeat(4097)}}],
    [ep('/ok'),{query:{tags:Array(51).fill('x')}}],
    [ep('/ok'),{query:{x:'a'.repeat(9000)}}],
    [ep('/ok',{inputSchema:{description:'x'.repeat(65537)}}),{}],
    [ep('/ok',{method:'POST'}),{body:deep}],
  ])await assert.rejects(core.executeRestEndpoint(endpoint,input),code('REST_INPUT_LIMIT'));
  assert.equal(hits.length,count);
});
test('T11 oversized and compressed response omits entire body',async()=>{
  for(const route of ['/huge','/compressed']){
    const r=await core.executeRestEndpoint(ep(route,{timeoutMs:5000}),{});
    assert.equal(r.code,'REST_RESPONSE_LIMIT');assert.equal(r.body,null);assert.equal(r.truncated,true);assert.equal(r.ok,false);assert.equal(r.status,200);
  }
});
function memoryStore(){
  const saved=[];
  return {saved,async save(file){saved.push(file);return {fileUrl:'https://files.test/'+saved.length,contentType:file.contentType,bytes:file.bytes.length};}};
}
test('large Base64 audio becomes a file link and the rest of the JSON stays',async()=>{
  const store=memoryStore();
  const r=await core.executeRestEndpoint(ep('/speech',{timeoutMs:10000,headers:credential(),responsePolicy:'redacted_body'}),{},undefined,{fileStore:store});
  assert.equal(r.ok,true);assert.equal(r.code,undefined);assert.equal(r.truncated,undefined);
  const [audio]=r.body.steps[0].content;
  assert.deepEqual(audio,{type:'audio',mime_type:'audio/wav',data:{fileUrl:'https://files.test/1',contentType:'audio/wav',bytes:speech.length}});
  assert.equal(r.body.id,'x');assert.ok(store.saved[0].bytes.equals(speech));
  assert.ok(JSON.stringify(r).length<2000);
});
test('binary response becomes a file link',async()=>{
  const store=memoryStore();
  const r=await core.executeRestEndpoint(ep('/mp3',{timeoutMs:10000}),{},undefined,{fileStore:store});
  assert.equal(r.body.contentType,'audio/mpeg');assert.ok(store.saved[0].bytes.equals(speech));
});
test('no file is stored when sanitized, when it carries a credential or when the text itself is too big',async()=>{
  const store=memoryStore(),options={fileStore:store};
  const meta=await core.executeRestEndpoint(ep('/speech',{timeoutMs:10000,headers:credential()}),{},undefined,options);
  assert.equal(meta.body,null);assert.equal(meta.code,'REST_RESPONSE_LIMIT');
  const leaky=await core.executeRestEndpoint(ep('/leaky',{headers:credential(),responsePolicy:'redacted_body'}),{},undefined,options);
  assert.equal(leaky.body,null);assert.equal(leaky.redacted,true);
  const huge=await core.executeRestEndpoint(ep('/huge',{timeoutMs:5000}),{},undefined,options);
  assert.equal(huge.code,'REST_RESPONSE_LIMIT');assert.equal(huge.body,null);assert.equal(huge.ok,false);
  assert.equal(store.saved.length,0);
});
test('more large responses than slots all finish',async()=>{
  const store=memoryStore();
  const results=await Promise.all(Array.from({length:7},()=>core.executeRestEndpoint(ep('/speech',{timeoutMs:20000}),{},undefined,{fileStore:store})));
  assert.ok(results.every(r=>r.ok));assert.equal(store.saved.length,7);
});
test('T12 protected response defaults to metadata only, trusted opt-in retains safe body',async()=>{
  const headers=credential();
  const meta=await core.executeRestEndpoint(ep('/ok',{headers}),{});
  assert.equal(meta.body,null);assert.equal(meta.redacted,true);assert.equal(meta.url,origin);assert.equal(meta.contentType,null);
  const trusted=await core.executeRestEndpoint(ep('/ok',{headers,responsePolicy:'redacted_body'}),{});
  assert.deepEqual(trusted.body,{ok:true});
});
test('T12 literal, bearer component, encoded and custom header echo never returned',async()=>{
  for(const route of ['/echo','/encoded','/reflect-url']){
    const r=await core.executeRestEndpoint(ep(route,{headers:credential(),responsePolicy:'redacted_body'}),{});
    assert.ok(!JSON.stringify(r).includes(sentinel),'sentinel leaked');
    if(route!=='/reflect-url')assert.equal(r.body,null);
  }
  const custom=await core.executeRestEndpoint(ep('/echo',{headers:core.encryptEndpointHeaders([{name:'X-Fixture-Token',value:sentinel,secret:true}]),responsePolicy:'redacted_body'}),{});
  assert.equal(custom.body,null);
});
test('T12 error body omitted even without credentials; fixed error not arbitrary payload',async()=>{
  const r=await core.executeRestEndpoint(ep('/error'),{});
  assert.equal(r.status,503);assert.equal(r.code,'UPSTREAM_HTTP_ERROR');assert.equal(r.body,null);
  const safe=core.publicRestError(new Error(sentinel));assert.equal(safe.code,'UPSTREAM_ERROR');
  assert.ok(!JSON.stringify([r,safe]).includes(sentinel));
});
test('T13 test mode returns full raw body with credentials masked; agent body unchanged',async()=>{
  const meta=await core.executeRestEndpoint(ep('/ok',{headers:credential()}),{},undefined,{includeRawBody:true});
  assert.equal(meta.body,null);assert.equal(meta.redacted,true);
  assert.deepEqual(meta.raw.body,{ok:true});assert.equal(meta.raw.status,200);assert.equal(meta.raw.truncated,false);
  const err=await core.executeRestEndpoint(ep('/error'),{},undefined,{includeRawBody:true});
  assert.equal(err.body,null);assert.equal(err.raw.status,503);assert.notEqual(err.raw.body,null);
  const echo=await core.executeRestEndpoint(ep('/echo',{headers:credential(),responsePolicy:'redacted_body'}),{},undefined,{includeRawBody:true});
  assert.equal(echo.body,null);assert.ok(!JSON.stringify(echo).includes(sentinel),'sentinel leaked in raw');
  const plain=await core.executeRestEndpoint(ep('/ok'),{});
  assert.equal(plain.raw,undefined);
});
test('T13 outputSchema additionalProperties:false prunes agent body',()=>{
  const schema={type:'object',additionalProperties:false,properties:{id:{},items:{type:'array',items:{type:'object',additionalProperties:false,properties:{n:{}}}},meta:{type:'object'}}};
  const out=core.projectToOutputSchema({id:1,secret:'x',items:[{n:1,cpf:'y'}],meta:{a:1,b:2}},schema);
  assert.deepEqual(out,{id:1,items:[{n:1}],meta:{a:1,b:2}});
  assert.deepEqual(core.projectToOutputSchema({a:1,b:2},{type:'object',properties:{a:{}}}),{a:1,b:2});
});
