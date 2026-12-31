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
// Texto da recusa do banco: distingue qual regra recusou (a mensagem vem do gatilho da migração).
const refusal = async (promise) => { try { await promise; return null; } catch (e) { return String(e.message); } };
const sqlState = async (promise) => { try { await promise; return null; } catch (e) { return e.meta?.code ?? /code: "(\w{5})"/.exec(String(e.message))?.[1] ?? e.code ?? String(e.message); } };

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
    const rejected = await refusal(prisma.$transaction([
      prisma.$executeRaw`DELETE FROM "Company" WHERE "ownerId" = ${owner.id}`,
      prisma.$executeRaw`INSERT INTO "Company" ("id","ownerId","name","updatedAt") VALUES (${randomUUID()}, ${owner.id}, ${name}, now())`,
    ]));
    assert.match(rejected, /Company_name_check|too long|value too long|22001|23514/, 'nome ' + name.length + ' caracteres deve violar a regra do nome, veio ' + rejected);
    assert.equal((await companiesOf(owner.id)).length, 1, 'a company original continua depois da recusa');
  }
});

test('a API recusa uma segunda company com 409, mantém a primeira e audita a recusa', async () => {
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
  const rows = await prisma.auditLog.findMany({ where: { companyId: before.id } });
  assert.equal(rows.length, 1);
  assert.deepEqual(
    { action: rows[0].action, outcome: rows[0].outcome, actorId: rows[0].actorId, targetType: rows[0].targetType, targetId: rows[0].targetId },
    { action: 'company.create', outcome: 'denied', actorId: user.id, targetType: 'company', targetId: before.id },
  );
});

test('o corpo do POST inválido é recusado com 400 sem criar nem auditar nada', async () => {
  const user = await register('api400');
  const cookie = await cookieFor(user);
  const [company] = await companiesOf(user.id);
  for (const data of [{ name: '' }, { name: 'x'.repeat(81) }, { name: 'a\u0001b' }, {}, { name: 5 }, { name: 'ok', extra: 1 }]) {
    const response = await api('POST', cookie, data);
    assert.equal(response.status, 400, JSON.stringify(data));
  }
  assert.equal(await prisma.auditLog.count({ where: { companyId: company.id } }), 0);
  assert.equal((await companiesOf(user.id)).length, 1);
});

test('a conta conserva a company: apagá-la ou entregá-la a outra conta é recusado no commit', async () => {
  const user = await register('conserva');
  const other = await register('conserva-outro');
  const [company] = await companiesOf(user.id);
  const [otherCompany] = await companiesOf(other.id);

  assert.match(await refusal(prisma.$executeRaw`DELETE FROM "Company" WHERE "id" = ${company.id}`), /ficaria sem company/, 'apagar a company deixaria a conta sem ela');
  assert.match(await refusal(prisma.$transaction([
    prisma.$executeRaw`DELETE FROM "Company" WHERE "id" = ${otherCompany.id}`,
    prisma.$executeRaw`UPDATE "Company" SET "ownerId" = ${other.id} WHERE "id" = ${company.id}`,
  ])), /ficaria sem company/, 'passar a company para outra conta deixaria a primeira sem ela');
  assert.match(await refusal(prisma.$transaction([
    prisma.$executeRaw`INSERT INTO "User" ("id","email","name","passwordHash","updatedAt") VALUES (${randomUUID()}, ${email('sem-company')}, 'Sem', 'x', now())`,
    prisma.$executeRaw`DELETE FROM "Company" WHERE "ownerId" = (SELECT "id" FROM "User" WHERE "email" = ${email('sem-company')})`,
  ])), /ficaria sem company/, 'conta criada na mesma transação não pode terminar sem company');
  assert.equal(await prisma.user.count({ where: { email: email('sem-company') } }), 0);

  assert.equal((await companiesOf(user.id)).length, 1);
  assert.equal((await companiesOf(user.id))[0].id, company.id);
  assert.equal((await companiesOf(other.id))[0].id, otherCompany.id);
});

test('mudar o dono da company sem passar os recursos junto é recusado', async () => {
  const owner = await register('troca-dono');
  const other = await register('troca-dono-outro');
  const [company] = await companiesOf(owner.id);
  await RESOURCES(owner.id).installation();
  // Cada conta continua com uma company ao fim; o que muda é que a company da primeira passa a ter outro dono.
  const rejected = await refusal(prisma.$transaction([
    prisma.$executeRaw`DELETE FROM "Company" WHERE "ownerId" = ${other.id}`,
    prisma.$executeRaw`UPDATE "Company" SET "ownerId" = ${other.id} WHERE "id" = ${company.id}`,
    prisma.$executeRaw`INSERT INTO "Company" ("id","ownerId","name","updatedAt") VALUES (${randomUUID()}, ${owner.id}, 'Nova', now())`,
  ]));
  assert.match(rejected, /Installation_company_owner_fkey/);
  const [kept] = await companiesOf(owner.id);
  assert.equal(kept.id, company.id, 'a company e o dono continuam os mesmos');
  assert.equal(await prisma.installation.count({ where: { userId: owner.id, companyId: company.id } }), 1);
  assert.equal((await companiesOf(other.id)).length, 1);
});

const RESOURCES = (userId, companyId) => {
  const company = companyId ? { companyId } : {};
  const slug = () => 'r-' + randomUUID().slice(0, 8);
  return {
    installation: () => prisma.installation.create({ data: { userId, ...company, slug: slug(), name: 'Legado', transport: 'http', config: 'x' } }),
    restService: () => prisma.restService.create({ data: { userId, ...company, slug: slug(), name: 'Serviço' } }),
    restEndpoint: () => prisma.restEndpoint.create({ data: { userId, ...company, slug: slug(), name: 'Endpoint', url: 'https://example.test/x', headers: 'x' } }),
    skillPackage: () => prisma.skillPackage.create({ data: { userId, ...company, sourceKey: 'github:fixture/' + slug(), name: 'Pacote' } }),
    storedValue: () => prisma.storedValue.create({ data: { userId, ...company, name: 'V' + randomUUID().slice(0, 8).toUpperCase().replace(/-/g, ''), kind: 'variable', value: '1' } }),
    restApiDefinition: () => prisma.restApiDefinition.create({ data: { userId, ...company, slug: slug(), name: 'Definição', operations: [], headerFields: [] } }),
    accessGrant: () => prisma.accessGrant.create({ data: { userId, ...company, type: 'token', name: 'chave', tokenPrefix: 'plw_x', tokenHash: core.sha256(randomUUID()) } }),
  };
};
const TABLES = { installation: 'Installation', restService: 'RestService', restEndpoint: 'RestEndpoint', skillPackage: 'SkillPackage', storedValue: 'StoredValue', restApiDefinition: 'RestApiDefinition', accessGrant: 'AccessGrant' };

test('recursos gravados sem companyId, como a versão anterior faz, recebem a company do dono', async () => {
  const owner = await register('recursos');
  const other = await register('recursos-outro');
  const [company] = await companiesOf(owner.id);
  const [otherCompany] = await companiesOf(other.id);
  for (const [kind, create] of Object.entries(RESOURCES(owner.id))) assert.equal((await create()).companyId, company.id, kind);
  for (const [kind, create] of Object.entries(RESOURCES(other.id))) assert.equal((await create()).companyId, otherCompany.id, kind);
});

test('os sete recursos recusam a company de outra conta, ao gravar e ao mudar dono ou company', async () => {
  const owner = await register('integra');
  const other = await register('integra-outro');
  const [company] = await companiesOf(owner.id);
  const [otherCompany] = await companiesOf(other.id);
  for (const [kind, table] of Object.entries(TABLES)) {
    assert.match(await refusal(RESOURCES(owner.id, otherCompany.id)[kind]()), /company_owner_fkey/, kind + ': gravar com a company de outra conta');
    const row = await RESOURCES(owner.id, company.id)[kind]();
    assert.equal(row.companyId, company.id, kind);
    // StoredValue tem uma trava própria (stored_value_guard): exige avanço de revisão em todo UPDATE, e por isso a revisão avança
    // aqui, e proíbe mudar userId, então por esse caminho a recusa é a dela ("identity is immutable") e a regra da company não é alcançável.
    const advance = table === 'StoredValue' ? ', "revision" = "revision" + 1' : '';
    const ownerChange = table === 'StoredValue' ? /stored value identity is immutable/ : /company_owner_fkey/;
    assert.match(await refusal(prisma.$executeRawUnsafe(`UPDATE "${table}" SET "companyId" = $1${advance} WHERE "id" = $2`, otherCompany.id, row.id)), /company_owner_fkey/, kind + ': mudar a company para a de outra conta');
    assert.match(await refusal(prisma.$executeRawUnsafe(`UPDATE "${table}" SET "userId" = $1${advance} WHERE "id" = $2`, other.id, row.id)), ownerChange, kind + ': mudar o dono sem mudar a company');
    const [current] = await prisma.$queryRawUnsafe(`SELECT "userId", "companyId" FROM "${table}" WHERE "id" = $1`, row.id);
    assert.deepEqual(current, { userId: owner.id, companyId: company.id }, kind + ' segue na company certa');
  }
});

test('excluir a conta apaga a company e os recursos, mas a auditoria fica com o mesmo registro e sem o autor', async () => {
  const user = await register('exclusao');
  const [company] = await companiesOf(user.id);
  await prisma.installation.create({ data: { userId: user.id, slug: 'x', name: 'X', transport: 'http', config: 'x' } });
  await core.recordAudit({ companyId: company.id, actorId: user.id, action: 'company.rename', targetType: 'company', targetId: company.id, outcome: 'allowed' });
  await prisma.user.delete({ where: { id: user.id } });
  assert.equal(await prisma.company.count({ where: { id: company.id } }), 0);
  assert.equal(await prisma.installation.count({ where: { companyId: company.id } }), 0);
  const rows = await prisma.auditLog.findMany({ where: { companyId: company.id } });
  assert.equal(rows.length, 1);
  assert.deepEqual(
    { companyId: rows[0].companyId, action: rows[0].action, targetType: rows[0].targetType, targetId: rows[0].targetId, outcome: rows[0].outcome, actorId: rows[0].actorId },
    { companyId: company.id, action: 'company.rename', targetType: 'company', targetId: company.id, outcome: 'allowed', actorId: null },
  );
});
