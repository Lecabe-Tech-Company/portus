const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');

assert.equal(process.env.PLUGWAY_TEST_DISPOSABLE,'1');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.DATABASE_URL,'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test');
delete process.env.ALLOW_PRIVATE_UPSTREAMS;
process.env.ENCRYPTION_KEY=randomBytes(32).toString('hex');
const { prisma: db }=require('../packages/core/dist/db');
const { StoredValueStore, canonicalStoredOrigin }=require('../packages/core/dist/stored-values');
const { encrypt, decrypt, encryptBound, decryptBound }=require('../packages/core/dist/crypto');
const { resolvePublicDestination }=require('../packages/core/dist/net');
const { createStoredValue, listStoredValues, getStoredValue, updateStoredValue, removeStoredValue }=require('../packages/core/dist');
const secret='fixture-only-'+randomUUID();
const nextSecret='rotated-fixture-'+randomUUID();
let a,b;
const ids=[];
let dnsCalls=0;
const resolver=(raw)=>resolvePublicDestination(raw,async host=>{
  dnsCalls++;
  if(host==='mixed.fixture.test')return [{address:'8.8.8.8',family:4},{address:'127.0.0.1',family:4}];
  if(host==='missing.fixture.test')throw new Error(secret);
  return [{address:'8.8.8.8',family:4}]; // synthetic DNS only, never opens a socket
});
const store=new StoredValueStore(db,resolver);
const code=expected=>error=>error?.code===expected&&!JSON.stringify({message:error.message,stack:error.stack}).includes(secret);
function newSecret(name,extra={}){return {name,kind:'secret',value:secret,allowedOrigins:['https://fixture.test'],...extra};}
function newVariable(name,extra={}){return {name,kind:'variable',value:'fixture',...extra};}
const raw=id=>db.storedValue.findUniqueOrThrow({where:{id}});
const context=row=>JSON.stringify(['plugway:stored-value:v1',row.userId,row.id,row.name,'secret']);
const resolveSecret=(id,url='https://fixture.test/data',userId=a.id)=>store.resolveValue({id,userId,kind:'secret',destinationUrl:url});
before(async()=>{
  for(const label of ['a','b']){
    const u=await db.user.create({data:{email:randomUUID()+'@example.test',name:label,passwordHash:'fixture-only'}});
    ids.push(u.id);if(label==='a')a=u;else b=u;
  }
});
after(async()=>{
  try{
    await db.restEndpointStoredValueRef.deleteMany({where:{userId:{in:ids}}});
    await db.user.deleteMany({where:{id:{in:ids}}});
  }finally{await db.$disconnect();}
});
test('E2-02 T13 facade CRUD metadata, tenant isolation and variable empty value',async()=>{
  const v=await createStoredValue(a.id,newVariable('EMPTY',{value:''}));
  assert.equal(v.value,'');assert.equal(v.valueSet,true);
  assert.equal((await getStoredValue(a.id,v.id)).value,'');
  await assert.rejects(getStoredValue(b.id,v.id),code('STORED_VALUE_NOT_FOUND'));
  assert.equal((await listStoredValues(b.id)).length,0);
  await assert.rejects(updateStoredValue(b.id,v.id,{revision:1,value:'foreign'}),code('STORED_VALUE_NOT_FOUND'));
  await assert.rejects(removeStoredValue(b.id,v.id,1),code('STORED_VALUE_NOT_FOUND'));
  const next=await updateStoredValue(a.id,v.id,{revision:1,value:'next'});
  assert.equal(next.revision,2);assert.equal(next.value,'next');
  await removeStoredValue(a.id,v.id,2);
  await assert.rejects(getStoredValue(a.id,v.id),code('STORED_VALUE_NOT_FOUND'));
});
test('E2-02 T14 strict input validation and names shared between kinds',async()=>{
  for(const input of [
    newVariable('lower'),newVariable('WITH-DASH'),newVariable('A',{value:'é'.repeat(4097)}),
    newVariable('A',{value:'\0'}),newVariable('A',{userId:b.id}),
    newSecret('A',{value:''}),newSecret('A',{value:'bad\nheader'}),
    newSecret('A',{ciphertext:'injected'}),newVariable('A',{allowedOrigins:['https://fixture.test']}),
  ]) await assert.rejects(store.create(a.id,input),code('STORED_VALUE_INVALID'));
  const v=await store.create(a.id,newVariable('SHARED'));
  await assert.rejects(store.create(a.id,newSecret('SHARED')),code('STORED_VALUE_NAME_CONFLICT'));
  const other=await store.create(b.id,newSecret('SHARED'));assert.notEqual(v.id,other.id);
  await assert.rejects(store.update(a.id,v.id,{revision:1,name:'RENAMED'}),code('STORED_VALUE_INVALID'));
  await assert.rejects(store.update(a.id,v.id,{revision:1,kind:'secret'}),code('STORED_VALUE_INVALID'));
  await assert.rejects(store.update(a.id,v.id,{revision:1}),code('STORED_VALUE_INVALID'));
});
test('E2-02 T15 secret metadata omits plaintext and ciphertext on all CRUD paths',async()=>{
  const s=await store.create(a.id,newSecret('MASKED'));
  const row=await raw(s.id);
  assert.equal(row.value,null);assert.ok(row.ciphertext.startsWith('v1.'));
  assert.ok(!row.ciphertext.includes(secret));
  const dto=[s,await store.get(a.id,s.id),...(await store.list(a.id,'secret'))];
  for(const x of dto){
    assert.equal(x.kind,'secret');assert.equal(x.valueSet,true);
    assert.equal(Object.hasOwn(x,'value'),false);assert.equal(Object.hasOwn(x,'ciphertext'),false);
    assert.ok(!JSON.stringify(x).includes(secret));assert.ok(!JSON.stringify(x).includes(row.ciphertext));
  }
  const changed=await store.update(a.id,s.id,{revision:1,description:'safe metadata'});
  assert.equal(changed.revision,2);assert.equal((await raw(s.id)).ciphertext,row.ciphertext);
  assert.ok(!JSON.stringify(changed).includes(secret));
});
test('E2-02 T15 contextual AES-GCM keeps legacy format separate and authenticates identity',async()=>{
  const legacy=encrypt(secret);
  assert.equal(decrypt(legacy),secret);
  const c='synthetic-context';
  const x=encryptBound(secret,c),y=encryptBound(secret,c);
  assert.notEqual(x,y);assert.equal(decryptBound(x,c),secret);
  assert.throws(()=>decryptBound(x,'other-context'));
  assert.throws(()=>decryptBound(legacy,c));
  assert.throws(()=>decrypt(x));
  assert.throws(()=>decryptBound(x+'.extra',c));
  assert.throws(()=>decryptBound(x.replace(/^v1\./,'v2.'),c));
  const s=await store.create(a.id,newSecret('AAD_A'));
  const other=await store.create(a.id,newSecret('AAD_B'));
  const row=await raw(s.id);
  assert.equal(decryptBound(row.ciphertext,context(row)),secret);
  await db.storedValue.update({where:{id:other.id},data:{ciphertext:row.ciphertext,revision:{increment:1}}});
  await assert.rejects(resolveSecret(other.id),code('STORED_VALUE_UNAVAILABLE'));
  const foreign=await store.create(b.id,newSecret('AAD_A'));
  await db.storedValue.update({where:{id:foreign.id},data:{ciphertext:row.ciphertext,revision:{increment:1}}});
  await assert.rejects(resolveSecret(foreign.id,'https://fixture.test/data',b.id),code('STORED_VALUE_UNAVAILABLE'));
});
test('E2-02 T16 origin canonicalization, exact HTTPS, public IP and DNS checks',async()=>{
  assert.equal(canonicalStoredOrigin('HTTPS://FIXTURE.TEST:443/'),'https://fixture.test');
  assert.equal(canonicalStoredOrigin('https://fixture.test:8443'),'https://fixture.test:8443');
  assert.equal(canonicalStoredOrigin('https://[2606:4700::1111]'),'https://[2606:4700::1111]');
  for(const origin of [
    'http://fixture.test','https://*.fixture.test','https://fixture.test/path',
    'https://fixture.test?','https://fixture.test#','https://user@fixture.test',
    'https://127.0.0.1','https://2130706433','https://[::1]','https://169.254.169.254',
    'https://localhost','https://foo.internal','https://fixture.test.','https://fixture.test:0',
    'https://fixture.test:65536','https://fixture.test\\x','https://%66ixture.test',
  ]) assert.throws(()=>canonicalStoredOrigin(origin),code('STORED_VALUE_ORIGIN_INVALID'));
  for(const allowedOrigins of [[],['https://fixture.test','https://FIXTURE.TEST:443/'],['https://mixed.fixture.test'],['https://missing.fixture.test']]){
    await assert.rejects(store.create(a.id,newSecret('ORIGIN_BAD',{allowedOrigins})),code('STORED_VALUE_ORIGIN_INVALID'));
  }
  const s=await store.create(a.id,newSecret('ORIGIN_OK',{allowedOrigins:['HTTPS://FIXTURE.TEST:443/','https://fixture.test:8443']}));
  assert.deepEqual(s.allowedOrigins,['https://fixture.test','https://fixture.test:8443']);
});
test('E2-02 T16 resolve origin and type before DNS/decryption; exact match only',async()=>{
  const s=await store.create(a.id,newSecret('EXACT'));
  const v=await store.create(a.id,newVariable('RESOLVABLE',{value:'company'}));
  const n=dnsCalls;
  for(const target of [
    'http://fixture.test/data','https://fixture.test.evil.test/data','https://sub.fixture.test/data',
    'https://fixture.test:8443/data','https://user@fixture.test/data','https://fixture.test/data#fragment',
  ])await assert.rejects(resolveSecret(s.id,target),code('STORED_VALUE_ORIGIN_DENIED'));
  await assert.rejects(resolveSecret(s.id,'https://fixture.test/data',b.id),code('STORED_VALUE_NOT_FOUND'));
  await assert.rejects(store.resolveValue({userId:a.id,id:s.id,kind:'variable'}),code('STORED_VALUE_TYPE_MISMATCH'));
  await assert.rejects(resolveSecret(v.id),code('STORED_VALUE_TYPE_MISMATCH'));
  assert.equal(dnsCalls,n);
  const resolved=await resolveSecret(s.id);
  assert.equal(resolved.value,secret);assert.equal(resolved.revision,1);assert.equal(resolved.destination.address,'8.8.8.8');
  assert.deepEqual(await store.resolveValue({userId:a.id,id:v.id,kind:'variable'}),{kind:'variable',value:'company',revision:1});
  await db.storedValue.update({where:{id:s.id},data:{ciphertext:encrypt(secret),revision:{increment:1}}});
  await assert.rejects(resolveSecret(s.id,'https://elsewhere.test'),code('STORED_VALUE_ORIGIN_DENIED'));
  await assert.rejects(resolveSecret(s.id),code('STORED_VALUE_UNAVAILABLE'));
});
test('E2-02 T16 revalidate current DNS before decrypting even after approved save',async()=>{
  let rebind=false;
  const changing=new StoredValueStore(db,raw=>resolvePublicDestination(raw,async()=>rebind?[{address:'8.8.8.8',family:4},{address:'10.0.0.1',family:4}]:[{address:'8.8.8.8',family:4}]));
  const s=await changing.create(a.id,newSecret('DNS_CHANGE'));
  rebind=true;
  await assert.rejects(changing.resolveValue({userId:a.id,id:s.id,kind:'secret',destinationUrl:'https://fixture.test/data'}),code('STORED_VALUE_ORIGIN_DENIED'));
  rebind=false;
  assert.equal((await changing.resolveValue({userId:a.id,id:s.id,kind:'secret',destinationUrl:'https://fixture.test/data'})).value,secret);
});
test('E2-02 T17 rotation preserves id and refs, next resolution sees new revision',async()=>{
  const s=await store.create(a.id,newSecret('ROTATION'));
  const ep=await db.restEndpoint.create({data:{userId:a.id,slug:'stored-rotation',name:'fixture',url:'https://fixture.test/data',headers:encrypt('{"headers":[]}')}});
  await db.restEndpointStoredValueRef.create({data:{userId:a.id,endpointId:ep.id,storedValueId:s.id}});
  const before=await raw(s.id);
  const changed=await store.update(a.id,s.id,{revision:1,value:nextSecret});
  assert.equal(changed.id,s.id);assert.equal(changed.revision,2);
  assert.notEqual((await raw(s.id)).ciphertext,before.ciphertext);
  assert.ok(!JSON.stringify(changed).includes(nextSecret));
  assert.equal((await resolveSecret(s.id)).value,nextSecret);
  assert.equal(await db.restEndpointStoredValueRef.count({where:{userId:a.id,storedValueId:s.id}}),1);
  await assert.rejects(store.update(a.id,s.id,{revision:1,value:'stale'}),code('STORED_VALUE_REVISION_CONFLICT'));
  const origins=await store.update(a.id,s.id,{revision:2,allowedOrigins:['https://other.fixture.test']});
  assert.equal(origins.revision,3);
  await assert.rejects(resolveSecret(s.id),code('STORED_VALUE_ORIGIN_DENIED'));
  assert.equal((await resolveSecret(s.id,'https://other.fixture.test/')).value,nextSecret);
});
test('E2-02 T17 CAS exactly one winner and revision guarded deletion',async()=>{
  const v=await store.create(a.id,newVariable('CAS'));
  const attempts=await Promise.allSettled([
    store.update(a.id,v.id,{revision:1,value:'one'}),
    store.update(a.id,v.id,{revision:1,value:'two'}),
  ]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
  const loser=attempts.find(x=>x.status==='rejected');
  assert.equal(loser.reason.code,'STORED_VALUE_REVISION_CONFLICT');
  assert.equal((await store.get(a.id,v.id)).revision,2);
  await assert.rejects(store.remove(a.id,v.id,1),code('STORED_VALUE_REVISION_CONFLICT'));
  await store.remove(a.id,v.id,2);
});
test('E2-02 T19 referenced delete conflicts without unlink; safe error contract',async()=>{
  const s=await store.create(a.id,newSecret('IN_USE'));
  const ep=await db.restEndpoint.create({data:{userId:a.id,slug:'stored-in-use',name:'fixture',url:'https://fixture.test/',headers:encrypt('{"headers":[]}')}});
  await db.restEndpointStoredValueRef.create({data:{userId:a.id,endpointId:ep.id,storedValueId:s.id}});
  await assert.rejects(store.remove(a.id,s.id,1),code('STORED_VALUE_IN_USE'));
  assert.equal(await db.restEndpointStoredValueRef.count({where:{storedValueId:s.id}}),1);
  await db.restEndpoint.delete({where:{id:ep.id}});
  await store.remove(a.id,s.id,1);
  await assert.rejects(store.get(a.id,s.id),code('STORED_VALUE_NOT_FOUND'));
});
test('E2-02 cancellation refuses resolution without DNS or disclosure',async()=>{
  const s=await store.create(a.id,newSecret('CANCELLED'));
  const controller=new AbortController();controller.abort();
  const n=dnsCalls;
  await assert.rejects(store.resolveValue({userId:a.id,id:s.id,kind:'secret',destinationUrl:'https://fixture.test/',signal:controller.signal}),code('STORED_VALUE_UNAVAILABLE'));
  assert.equal(dnsCalls,n);
});
