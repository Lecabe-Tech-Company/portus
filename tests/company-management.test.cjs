// PORT-24 entrega 1: a página da company (nome editável só pelo dono), canManage decidido no servidor,
// recusa genérica e auditoria sem credenciais (RN-COMP-04 a RN-COMP-06).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');

assert.equal(process.env.PLUGWAY_TEST_DISPOSABLE, '1', 'Use o banco descartável');
assert.equal(process.env.DATABASE_URL, 'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test');
assert.equal(process.env.NODE_ENV, 'test');
process.env.ENCRYPTION_KEY = randomBytes(32).toString('hex');

require('reflect-metadata');
const { Module } = require('@nestjs/common');
const { NestFactory, APP_GUARD } = require('@nestjs/core');
const cookieParser = require('cookie-parser');
const core = require('../packages/core/dist');
const { CompanyController } = require('../apps/api/dist/company/company.controller');
const { SessionGuard } = require('../apps/api/dist/common/session');
const { csrfGuard } = require('../apps/api/dist/common/csrf');

const { prisma } = core;
const run = randomUUID();
const userIds = [];
let app, origin;

class CompanyModule {}
Module({ controllers: [CompanyController], providers: [{ provide: APP_GUARD, useClass: SessionGuard }] })(CompanyModule);

async function newUser(label) {
  const user = await prisma.user.create({ data: { email: run + '-' + label + '@example.test', name: label, passwordHash: 'fixture-not-a-password' } });
  userIds.push(user.id);
  const token = randomUUID();
  await prisma.session.create({ data: { userId: user.id, tokenHash: core.sha256(token), expiresAt: new Date(Date.now() + 600000), mfaPassed: true } });
  return { user, cookie: 'plugway_session=' + token, company: await prisma.company.findUniqueOrThrow({ where: { ownerId: user.id } }) };
}
const api = (method, cookie, data, csrf = true) => fetch(origin + '/api/company', {
  method, headers: { ...(cookie ? { cookie } : {}), ...(csrf ? { 'x-requested-with': 'plugway' } : {}), 'content-type': 'application/json' },
  ...(data === undefined ? {} : { body: JSON.stringify(data) }),
});

before(async () => {
  app = await NestFactory.create(CompanyModule, { logger: false, abortOnError: false });
  app.use(cookieParser());
  app.use(csrfGuard);
  app.setGlobalPrefix('api');
  await app.listen(0, '127.0.0.1');
  origin = 'http://127.0.0.1:' + app.getHttpServer().address().port;
});
after(async () => {
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  if (app) await app.close();
  await prisma.$disconnect();
});

test('GET devolve a company do dono, o papel e o resultado de canManage para cada ação', async () => {
  const { cookie, company } = await newUser('leitor');
  const response = await api('GET', cookie);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.id, company.id);
  assert.equal(body.name, 'Company de leitor');
  assert.equal(body.role, 'owner');
  assert.deepEqual(body.can, core.manageCapabilities('owner'));
  assert.equal(body.can.rename_company, true);
});

test('o dono renomeia a company, o nome é aparado e a ação é auditada com os campos mínimos', async () => {
  const { user, cookie, company } = await newUser('dono');
  const response = await api('PATCH', cookie, { name: '  Lecabe Tech  ' });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).name, 'Lecabe Tech');
  assert.equal((await prisma.company.findUniqueOrThrow({ where: { id: company.id } })).name, 'Lecabe Tech');
  const rows = await prisma.auditLog.findMany({ where: { companyId: company.id } });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].actorId, user.id);
  assert.equal(rows[0].action, 'company.rename');
  assert.equal(rows[0].targetType, 'company');
  assert.equal(rows[0].targetId, company.id);
  assert.equal(rows[0].outcome, 'allowed');
  assert.ok(Date.now() - rows[0].createdAt.getTime() < 60000);
});

test('sem sessão ou sem o cabeçalho anti-CSRF a rota recusa e nada muda', async () => {
  const { cookie, company } = await newUser('sem-sessao');
  assert.equal((await api('GET', undefined)).status, 401);
  assert.equal((await api('PATCH', undefined, { name: 'Invasor' })).status, 401);
  assert.equal((await api('PATCH', cookie, { name: 'Invasor' }, false)).status, 403);
  assert.equal((await prisma.company.findUniqueOrThrow({ where: { id: company.id } })).name, 'Company de sem-sessao');
});

test('nome vazio, longo demais ou campo extra são recusados com 400 e a company não muda', async () => {
  const { cookie, company } = await newUser('invalido');
  const outra = await newUser('invalido-outra');
  for (const body of [{ name: '' }, { name: '   ' }, { name: 'x'.repeat(81) }, {}, { name: 42 },
    { name: 'Ok', ownerId: outra.user.id }, { name: 'Ok', id: outra.company.id }, { name: 'Ok', permissionVersion: 99 }]) {
    assert.equal((await api('PATCH', cookie, body)).status, 400, JSON.stringify(body));
    assert.equal((await prisma.company.findUniqueOrThrow({ where: { id: company.id } })).name, 'Company de invalido', 'nome mudou com ' + JSON.stringify(body));
  }
  assert.equal(await prisma.auditLog.count({ where: { companyId: company.id } }), 0, 'entrada inválida não é decisão de gestão');
  assert.equal((await api('PATCH', cookie, { name: 'x'.repeat(80) })).status, 200);
  const untouched = await prisma.company.findUniqueOrThrow({ where: { id: outra.company.id } });
  assert.equal(untouched.name, 'Company de invalido-outra');
  assert.equal(untouched.permissionVersion, 1);
  assert.equal((await prisma.company.findUniqueOrThrow({ where: { id: company.id } })).permissionVersion, 1);
});

test('o limite conta caracteres como o banco: 80 emojis passam, 81 não, e o erro vem no campo name', async () => {
  const { cookie } = await newUser('caracteres');
  const emojis = (n) => '😀'.repeat(n);
  const ok = await api('PATCH', cookie, { name: emojis(80) });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).name, emojis(80));
  const tooLong = await api('PATCH', cookie, { name: emojis(81) });
  assert.equal(tooLong.status, 400);
  assert.deepEqual((await tooLong.json()).fields, { name: 'Use até 80 caracteres' });
  const control = await api('PATCH', cookie, { name: 'a\u0001b' });
  assert.equal(control.status, 400);
  assert.equal((await control.json()).fields.name, 'Use só caracteres que podem ser impressos');
  const lone = await api('PATCH', cookie, { name: 'a\ud800b' });
  assert.equal(lone.status, 400);
  assert.equal((await lone.json()).fields.name, 'Use só caracteres que podem ser impressos');
  const empty = await api('PATCH', cookie, { name: '   ' });
  assert.deepEqual((await empty.json()).fields, { name: 'Informe o nome da company' });
});

test('renomear a própria company não altera a company de outra conta', async () => {
  const a = await newUser('isolada-a');
  const b = await newUser('isolada-b');
  assert.equal((await api('PATCH', a.cookie, { name: 'Só da A' })).status, 200);
  assert.equal((await prisma.company.findUniqueOrThrow({ where: { id: b.company.id } })).name, 'Company de isolada-b');
  assert.equal((await (await api('GET', b.cookie)).json()).name, 'Company de isolada-b');
});

test('quem não é dono é recusado pelo core, a recusa é auditada e o nome não muda', async () => {
  const { user, company } = await newUser('recusa');
  for (const role of ['admin', 'member']) {
    const result = await core.renameCompany({ userId: user.id, companyId: company.id, role }, 'Tomada de ' + role);
    assert.deepEqual(result, { status: 'denied' });
  }
  assert.equal((await prisma.company.findUniqueOrThrow({ where: { id: company.id } })).name, 'Company de recusa');
  const rows = await prisma.auditLog.findMany({ where: { companyId: company.id }, orderBy: { createdAt: 'asc' } });
  assert.deepEqual(rows.map((r) => [r.action, r.outcome, r.actorId]), [['company.rename', 'denied', user.id], ['company.rename', 'denied', user.id]]);
});

test('a auditoria guarda só os campos fixos: uma credencial passada junto nunca chega ao banco', async () => {
  const { user, company } = await newUser('sigilo');
  const sentinel = 'sentinela-' + randomUUID();
  await core.recordAudit({ companyId: company.id, actorId: user.id, action: 'company.rename', targetType: 'company', targetId: company.id,
    outcome: 'allowed', password: sentinel, token: sentinel, headers: { authorization: sentinel } });
  const dump = JSON.stringify(await prisma.$queryRaw`SELECT a.* FROM "AuditLog" a WHERE a."companyId" = ${company.id}`);
  assert.ok(dump.includes('company.rename'));
  assert.ok(!dump.includes(sentinel), 'credencial encontrada no registro de auditoria');
  assert.deepEqual((await prisma.$queryRaw`SELECT column_name FROM information_schema.columns WHERE table_name = 'AuditLog' ORDER BY column_name`).map((c) => c.column_name),
    ['action', 'actorId', 'companyId', 'createdAt', 'id', 'outcome', 'targetId', 'targetType']);
});

test('a auditoria recusa ação ou alvo fora do formato', async () => {
  const { company } = await newUser('formato');
  for (const bad of [{ action: 'Renomear Company!' }, { action: '' }, { targetType: 'x'.repeat(33) }, { targetType: 'Company' }]) {
    await assert.rejects(core.recordAudit({ companyId: company.id, actorId: null, action: 'company.rename', targetType: 'company', outcome: 'denied', ...bad }), /inválido/);
  }
  assert.equal(await prisma.auditLog.count({ where: { companyId: company.id } }), 0);
});
