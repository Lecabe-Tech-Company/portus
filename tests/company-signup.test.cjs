// PORT-24 entrega 1: aceite 2 (conta nova nasce com 1 company, na mesma transação), a parte de company do aceite 3
// (unicidade no banco e na API) e a versão anterior sobre o banco migrado (gravações sem companyId).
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
const { AuthService } = require('../apps/api/dist/auth/auth.service');
const { SessionGuard } = require('../apps/api/dist/common/session');
const { csrfGuard } = require('../apps/api/dist/common/csrf');

const { prisma } = core;
const run = randomUUID();
const userIds = [];
let app, origin;

class CompanyModule {}
Module({ controllers: [CompanyController], providers: [{ provide: APP_GUARD, useClass: SessionGuard }] })(CompanyModule);

// A confirmação por e-mail é um serviço externo; o cadastro em si usa o AuthService real.
const auth = new AuthService({ sendAction: async () => {} }, {});
const email = (label) => run + '-' + label + '@example.test';
async function register(label, name = label) {
  await auth.register(name, email(label), 'a-long-fixture-password-1');
  const user = await prisma.user.findUniqueOrThrow({ where: { email: email(label) } });
  userIds.push(user.id);
  return user;
}
const companiesOf = (userId) => prisma.company.findMany({ where: { ownerId: userId } });
async function cookieFor(user) {
  const token = randomUUID();
  await prisma.session.create({ data: { userId: user.id, tokenHash: core.sha256(token), expiresAt: new Date(Date.now() + 600000), mfaPassed: true } });
  return 'plugway_session=' + token;
}
const api = (method, cookie, data) => fetch(origin + '/api/company', {
  method, headers: { ...(cookie ? { cookie } : {}), 'x-requested-with': 'plugway', 'content-type': 'application/json' },
  ...(data === undefined ? {} : { body: JSON.stringify(data) }),
});
const sqlState = async (promise) => { try { await promise; return null; } catch (e) { return e.meta?.code ?? e.code ?? String(e.message); } };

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

test('conta nova pelo cadastro nasce com exatamente 1 company, nomeada pela conta', async () => {
  const user = await register('novo', 'Maria Souza');
  const companies = await companiesOf(user.id);
  assert.equal(companies.length, 1);
  assert.equal(companies[0].name, 'Company de Maria Souza');
  assert.equal(companies[0].permissionVersion, 1);
});

test('conta criada direto no banco, como a versão anterior faz, também nasce com company', async () => {
  const id = randomUUID();
  await prisma.$executeRaw`INSERT INTO "User" ("id","email","name","passwordHash","updatedAt") VALUES (${id}, ${email('antigo')}, 'Legado', 'x', now())`;
  userIds.push(id);
  assert.equal((await companiesOf(id)).length, 1);
});

test('nome longo da conta vira nome de company dentro do limite de 80 caracteres', async () => {
  const user = await register('longo', 'N'.repeat(120));
  const [company] = await companiesOf(user.id);
  assert.equal(company.name.length, 80);
});

test('cadastros simultâneos ganham uma company cada', async () => {
  const users = await Promise.all([1, 2, 3, 4, 5].map((n) => register('paralelo' + n, 'Paralelo ' + n)));
  for (const user of users) assert.equal((await companiesOf(user.id)).length, 1);
});

test('se a criação da company falha, a conta não é criada', async () => {
  await prisma.$executeRawUnsafe(`ALTER TABLE "Company" ADD CONSTRAINT "company_signup_fail" CHECK ("name" <> 'Company de Falha') NOT VALID`);
  try {
    await assert.rejects(auth.register('Falha', email('falha'), 'a-long-fixture-password-1'));
    assert.equal(await prisma.user.count({ where: { email: email('falha') } }), 0);
    const failed = await sqlState(prisma.$executeRaw`INSERT INTO "User" ("id","email","name","passwordHash","updatedAt") VALUES (${randomUUID()}, ${email('falha2')}, 'Falha', 'x', now())`);
    assert.equal(failed, '23514', 'a inserção direta também deve falhar pela regra da company');
    assert.equal(await prisma.user.count({ where: { email: email('falha2') } }), 0);
  } finally {
    await prisma.$executeRawUnsafe(`ALTER TABLE "Company" DROP CONSTRAINT "company_signup_fail"`);
  }
});

test('o banco rejeita uma segunda company para a mesma conta e nome vazio ou longo demais', async () => {
  const user = await register('unica');
  const second = await sqlState(prisma.$executeRaw`INSERT INTO "Company" ("id","ownerId","name","updatedAt") VALUES (${randomUUID()}, ${user.id}, 'Outra', now())`);
  assert.equal(second, '23505', 'segunda company deve violar a unicidade');
  assert.equal((await companiesOf(user.id)).length, 1);
  for (const name of ['', '   ', 'x'.repeat(81)]) {
    const owner = await register('nome' + name.length);
    await prisma.company.delete({ where: { ownerId: owner.id } });
    const rejected = await sqlState(prisma.$executeRaw`INSERT INTO "Company" ("id","ownerId","name","updatedAt") VALUES (${randomUUID()}, ${owner.id}, ${name}, now())`);
    assert.ok(['23514', '22001'].includes(rejected), 'nome ' + name.length + ' caracteres deve violar a regra do nome, veio ' + rejected);
  }
});

test('a API recusa uma segunda company com 409 e erro claro, e mantém a primeira', async () => {
  const user = await register('api409');
  const cookie = await cookieFor(user);
  const before = (await companiesOf(user.id))[0];
  const response = await api('POST', cookie, { name: 'Segunda' });
  assert.equal(response.status, 409);
  const body = await response.json();
  assert.equal(body.code, 'COMPANY_EXISTS');
  assert.equal(body.message, 'Esta conta já tem uma company');
  const after = await companiesOf(user.id);
  assert.equal(after.length, 1);
  assert.equal(after[0].id, before.id);
  assert.equal(after[0].name, before.name);
});

test('recursos gravados sem companyId, como a versão anterior faz, recebem a company do dono', async () => {
  const owner = await register('recursos');
  const other = await register('recursos-outro');
  const [company] = await companiesOf(owner.id);
  const [otherCompany] = await companiesOf(other.id);
  const base = { userId: owner.id };
  const installation = await prisma.installation.create({ data: { ...base, slug: 'legado', name: 'Legado', transport: 'http', config: 'x' } });
  const service = await prisma.restService.create({ data: { ...base, slug: 'servico', name: 'Serviço' } });
  const endpoint = await prisma.restEndpoint.create({ data: { ...base, slug: 'endpoint', name: 'Endpoint', url: 'https://example.test/x', headers: 'x' } });
  const pack = await prisma.skillPackage.create({ data: { ...base, sourceKey: 'github:fixture/legado', name: 'Pacote' } });
  const value = await prisma.storedValue.create({ data: { ...base, name: 'LOJA', kind: 'variable', value: '1' } });
  const grant = await prisma.accessGrant.create({ data: { ...base, type: 'token', name: 'chave', tokenPrefix: 'plw_x', tokenHash: core.sha256(randomUUID()) } });
  for (const row of [installation, service, endpoint, pack, value, grant]) assert.equal(row.companyId, company.id);
  const foreign = await prisma.installation.create({ data: { userId: other.id, slug: 'legado', name: 'Legado', transport: 'http', config: 'x' } });
  assert.equal(foreign.companyId, otherCompany.id);
  assert.notEqual(foreign.companyId, company.id);
});

test('excluir a conta apaga a company e os recursos, mas a auditoria fica', async () => {
  const user = await register('exclusao');
  const [company] = await companiesOf(user.id);
  await prisma.installation.create({ data: { userId: user.id, slug: 'x', name: 'X', transport: 'http', config: 'x' } });
  await core.recordAudit({ companyId: company.id, actorId: user.id, action: 'company.rename', targetType: 'company', targetId: company.id, outcome: 'allowed' });
  await prisma.user.delete({ where: { id: user.id } });
  assert.equal(await prisma.company.count({ where: { id: company.id } }), 0);
  assert.equal(await prisma.installation.count({ where: { companyId: company.id } }), 0);
  assert.equal(await prisma.auditLog.count({ where: { companyId: company.id } }), 1);
});
