const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');

assert.equal(process.env.PLUGWAY_TEST_DISPOSABLE, '1');
assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.DATABASE_URL, 'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test');
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');
const { PrismaClient } = require('@prisma/client');
const { encrypt } = require('../packages/core/dist/crypto');
const db = new PrismaClient();
const users = [];
let a,b,ea,eb;
const prefix = randomUUID();
const sentinel = 'synthetic-' + randomUUID();
const ciphertext = encrypt(sentinel);
function variable(userId,name,extra={}) {return {userId,name,kind:'variable',value:'fixture',...extra};}
function secret(userId,name,extra={}) {return {userId,name,kind:'secret',ciphertext,allowedOrigins:['https://fixture.test'],...extra};}
function value(data) {return db.storedValue.create({data});}
function ref(userId,endpointId,storedValueId) {return db.restEndpointStoredValueRef.create({data:{userId,endpointId,storedValueId}});}
async function user(label) {
  const u=await db.user.create({data:{email:prefix+'-'+label+'@example.test',name:label,passwordHash:'fixture-not-password'}});
  users.push(u.id);
  return u;
}
async function endpoint(userId,slug){
  return db.restEndpoint.create({data:{userId,slug,name:slug,url:'https://fixture.test/',headers:encrypt(JSON.stringify({headers:[]}))}});
}
before(async()=>{
  a=await user('a'); b=await user('b');
  ea=await endpoint(a.id,'a-endpoint');eb=await endpoint(b.id,'b-endpoint');
});
after(async()=>{
  try{
    await db.restEndpointStoredValueRef.deleteMany({where:{userId:{in:users}}});
    await db.user.deleteMany({where:{id:{in:users}}});
  }finally{await db.$disconnect();}
});
test('E2-01 T13 tenant namespace unique across kinds, same name allowed in other account',async()=>{
  const av=await value(secret(a.id,'SHARED_NAME'));
  const bv=await value(variable(b.id,'SHARED_NAME'));
  assert.notEqual(av.id,bv.id);
  assert.equal(av.revision,1);assert.equal(bv.revision,1);
  assert.equal(av.value,null);assert.equal(bv.ciphertext,null);
  assert.equal(av.ciphertext,ciphertext);
  assert.ok(!av.ciphertext.includes(sentinel));
  await assert.rejects(value(variable(a.id,'SHARED_NAME')),e=>e.code==='P2002');
  assert.equal(await db.storedValue.findUnique({where:{userId_id:{userId:b.id,id:av.id}}}),null);
});
test('E2-01 T14 uppercase ASCII name and bounds',async()=>{
  for(const name of ['','lowercase','1FIRST','WITH-DASH','ÁBC','A'.repeat(65)]){
    await assert.rejects(value(variable(a.id,name)));
  }
  assert.equal((await value(variable(a.id,'A_123'))).name,'A_123');
  assert.equal((await value(variable(a.id,'A'.repeat(64)))).name.length,64);
});
test('E2-01 T15 payload exclusivity, envelope structure, limits and empty variable',async()=>{
  for(const [i,data] of [
    secret(a.id,'INVALID_SECRET',{value:sentinel}),
    secret(a.id,'INVALID_SECRET',{ciphertext:null}),
    secret(a.id,'INVALID_SECRET',{ciphertext:sentinel}),
    secret(a.id,'INVALID_SECRET',{ciphertext:'v1.'+'a'.repeat(16)+'.'+'b'.repeat(22)+'.'}),
    variable(a.id,'INVALID_VARIABLE',{ciphertext}),
    variable(a.id,'INVALID_VARIABLE',{value:null}),
    variable(a.id,'INVALID_VARIABLE',{value:'é'.repeat(4097)}),
    variable(a.id,'INVALID_VARIABLE',{description:'x'.repeat(501)}),
  ].entries()){
    await assert.rejects(value({...data,name:'INVALID_PAYLOAD_'+i}));
  }
  const empty=await value(variable(a.id,'EMPTY_VALUE',{value:''}));
  assert.equal(empty.value,'');
  assert.deepEqual(empty.allowedOrigins,[]);
});
test('E2-01 T16 origin allowlist structurally exact, HTTPS, nonempty and distinct',async()=>{
  for(const origins of [
    [],['http://fixture.test'],['https://*.fixture.test'],['https://fixture.test/'],
    ['https://fixture.test/path'],['https://fixture.test?x=1'],['https://fixture.test#x'],
    ['https://user@fixture.test'],['https://fixture.test:443'],['https://fixture.test:65536'],
    ['https://fixture.test:0'],['https://fixture.test:00080'],['https://FIXTURE.test'],
    ['https://fixture.test','https://fixture.test'],Array.from({length:51},(_,i)=>'https://host'+i+'.test'),
  ])await assert.rejects(value(secret(a.id,'INVALID_ORIGIN',{allowedOrigins:origins})));
  await assert.rejects(value(variable(a.id,'VARIABLE_ORIGIN',{allowedOrigins:['https://fixture.test']})));
  const s=await value(secret(a.id,'VALID_ORIGIN',{allowedOrigins:['https://fixture.test','https://fixture.test:8443','https://[2606:4700::1111]']}));
  assert.equal(s.allowedOrigins.length,3);
});
test('E2-01 T17 identity immutable, revision initial one and sequential',async()=>{
  await assert.rejects(value(variable(a.id,'REV_BAD',{revision:2})));
  const s=await value(variable(a.id,'IMMUTABLE'));
  for(const data of [
    {name:'RENAMED',revision:2},
    {kind:'secret',value:null,ciphertext,allowedOrigins:['https://fixture.test'],revision:2},
    {userId:b.id,revision:2},
    {id:randomUUID(),revision:2},
    {createdAt:new Date(0),revision:2},
    {description:'without increment'},
    {revision:3},
  ]) await assert.rejects(db.storedValue.update({where:{id:s.id},data}));
  const current=await db.storedValue.findUniqueOrThrow({where:{id:s.id}});
  assert.equal(current.revision,1);assert.equal(current.name,'IMMUTABLE');
  const updated=await db.storedValue.update({where:{id:s.id},data:{value:'changed',revision:{increment:1}}});
  assert.equal(updated.revision,2);
});
test('E2-01 T17 concurrent revision predicate supports one CAS winner',async()=>{
  const s=await value(variable(a.id,'CAS_VALUE'));
  const cas=next=>db.storedValue.updateMany({where:{id:s.id,userId:a.id,revision:1},data:{value:next,revision:{increment:1}}});
  const results=await Promise.all([cas('first'),cas('second')]);
  assert.deepEqual(results.map(x=>x.count).sort(),[0,1]);
  const current=await db.storedValue.findUniqueOrThrow({where:{id:s.id}});
  assert.equal(current.revision,2);assert.ok(['first','second'].includes(current.value));
  const foreign=await db.storedValue.updateMany({where:{id:s.id,userId:b.id,revision:2},data:{value:'denied',revision:{increment:1}}});
  assert.equal(foreign.count,0);
});
test('E2-01 T18 both reference FKs enforce same tenant, unique pair',async()=>{
  const av=await value(variable(a.id,'REF_VALUE'));
  const bv=await value(variable(b.id,'REF_VALUE'));
  await assert.rejects(ref(a.id,ea.id,bv.id));
  await assert.rejects(ref(a.id,eb.id,av.id));
  await assert.rejects(ref(b.id,ea.id,bv.id));
  const r=await ref(a.id,ea.id,av.id);
  assert.equal(r.storedValueId,av.id);
  await assert.rejects(ref(a.id,ea.id,av.id),e=>e.code==='P2002');
  assert.equal(await db.restEndpointStoredValueRef.count({where:{storedValueId:av.id}}),1);
});
test('E2-01 T19 deleting referenced value denied, one value may serve two endpoints',async()=>{
  const s=await value(secret(a.id,'REUSED_SECRET'));
  const e1=await endpoint(a.id,'reuse-one'),e2=await endpoint(a.id,'reuse-two');
  await ref(a.id,e1.id,s.id);await ref(a.id,e2.id,s.id);
  // Deferred FK checks at transaction commit; no orphan or silent removal.
  await assert.rejects(db.storedValue.delete({where:{id:s.id}}));
  assert.equal(await db.restEndpointStoredValueRef.count({where:{userId:a.id,storedValueId:s.id}}),2);
  assert.ok(await db.storedValue.findUnique({where:{id:s.id}}));
  await db.restEndpoint.delete({where:{id:e1.id}});
  assert.equal(await db.restEndpointStoredValueRef.count({where:{storedValueId:s.id}}),1);
  await assert.rejects(db.storedValue.delete({where:{id:s.id}}));
  await db.restEndpoint.delete({where:{id:e2.id}});
  assert.equal(await db.restEndpointStoredValueRef.count({where:{storedValueId:s.id}}),0);
  await db.storedValue.delete({where:{id:s.id}});
  assert.equal(await db.storedValue.findUnique({where:{id:s.id}}),null);
});
test('E2-01 T19 atomic reference replacement rolls back if tenant invalid',async()=>{
  const old=await value(variable(a.id,'TX_OLD')), next=await value(variable(b.id,'TX_NEXT'));
  const ep=await endpoint(a.id,'tx-ref');
  await ref(a.id,ep.id,old.id);
  await assert.rejects(db.$transaction(async tx=>{
    await tx.restEndpointStoredValueRef.deleteMany({where:{userId:a.id,endpointId:ep.id}});
    await tx.restEndpointStoredValueRef.create({data:{userId:a.id,endpointId:ep.id,storedValueId:next.id}});
  }));
  assert.equal(await db.restEndpointStoredValueRef.count({where:{userId:a.id,endpointId:ep.id,storedValueId:old.id}}),1);
});
test('E2-01 T20 account deletion cascades values/endpoints/references, preserves other tenant',async()=>{
  const u=await user('delete-account');
  const s=await value(secret(u.id,'DELETE_SECRET'));
  const ep=await endpoint(u.id,'delete-endpoint');
  await ref(u.id,ep.id,s.id);
  const other=await value(variable(b.id,'KEEP_VALUE'));
  // Same delete operation as existing LGPD account removal.
  await db.user.delete({where:{id:u.id}});
  assert.equal(await db.storedValue.count({where:{userId:u.id}}),0);
  assert.equal(await db.restEndpoint.count({where:{userId:u.id}}),0);
  assert.equal(await db.restEndpointStoredValueRef.count({where:{userId:u.id}}),0);
  assert.ok(await db.storedValue.findUnique({where:{id:other.id}}));
});
