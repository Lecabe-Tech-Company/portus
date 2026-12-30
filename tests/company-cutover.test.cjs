// PORT-24 entrega 1, "versão anterior sobre o banco migrado" e "uma chave antiga usa os mesmos recursos": a troca de
// versão acontece com a versão anterior ainda gravando, e uma troca de dono da company não pode deixar um recurso novo
// na company de outro dono. Os dois cenários precisam de conexões independentes (o Postgres em memória tem uma sessão
// só), então o nome dos testes leva "simultânea", que o roteiro do Postgres em memória pula; o Postgres real roda todos.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const baseUrl = 'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test';
assert.equal(process.env.PLUGWAY_TEST_DISPOSABLE, '1', 'Use o banco descartável');
assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.DATABASE_URL, baseUrl);
const { prepare, until, deferred } = require('./support/company-schema.cjs');

const addUser = (db, id, name) => db.$executeRawUnsafe(`INSERT INTO "User" ("id","email","name","passwordHash","updatedAt") VALUES ($1,$2,$3,'fixture',now())`, id, name + '@example.test', name);
const addInstallation = (db, userId) => db.$executeRawUnsafe(
  `INSERT INTO "Installation" ("id","userId","slug","name","transport","config","updatedAt") VALUES ($1,$2,'github','GitHub','http'::"Transport",'x',now())`, randomUUID(), userId);
const addService = async (db, userId) => {
  const id = randomUUID();
  await db.$executeRawUnsafe(`INSERT INTO "RestService" ("id","userId","slug","name","updatedAt") VALUES ($1,$2,'omie','Omie',now())`, id, userId);
  await db.$executeRawUnsafe(`INSERT INTO "RestEndpoint" ("id","userId","serviceId","slug","name","url","headers","updatedAt") VALUES ($1,$2,$3,'clientes','Clientes','https://example.test/x','x',now())`, randomUUID(), userId, id);
  return id;
};

// O texto da consulta não serve de marcador (o PostgreSQL o corta em 1024 bytes), então cada sessão é achada pelo nome que o
// teste deu a ela. Uma sessão "espera" quando está presa num bloqueio ou dormindo entre tentativas, seja qual for a estratégia
// da migração para esperar as tabelas ficarem livres.
const isWaiting = (db, app) => async () => (await db.$queryRawUnsafe(
  `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND application_name = $1 AND state = 'active' AND (wait_event_type = 'Lock' OR wait_event = 'PgSleep')`, app))[0].n > 0;
// Mensagens de recusa que uma gravação concorrente com a exclusão da conta pode receber: a conta já não existe, nada além disso.
const ACCOUNT_GONE = /foreign key constraint|não tem company/i;

async function cutoverWithOldWriter({ seedWriterWork, oldSteps }) {
  const env = await prepare();
  const holding = deferred(), release = deferred();
  let oldWriter = Promise.resolve(null), migration;
  try {
    const { admin } = env;
    const ana = randomUUID(), bruno = randomUUID();
    await addUser(admin, ana, 'ana');
    await addUser(admin, bruno, 'bruno');
    await seedWriterWork(admin, ana);
    await addInstallation(admin, bruno);

    const writer = env.client();
    // Uma transação da versão anterior, como o código antigo a escreve: pega linhas na ordem dele e só termina depois que a migração começou.
    oldWriter = writer.$transaction(async (tx) => {
      await oldSteps.first(tx, ana);
      holding.resolve();
      await release.promise;
      await oldSteps.second(tx, ana);
    }, { timeout: 120000, maxWait: 20000 }).then(() => null, (e) => e);
    await holding.promise;

    migration = env.applyCompany();
    let finished = null;
    void migration.done.then((r) => { finished = r; });
    const waiting = isWaiting(admin, env.migrationApp);
    await until(async () => { if (finished) assert.fail('a migração terminou sem esperar a transação antiga: ' + finished.out); return waiting(); }, 'a migração esperando as tabelas ficarem livres');
    release.resolve();
    const writerError = await oldWriter;
    assert.equal(writerError, null, 'a transação antiga foi abortada pela troca: ' + (writerError?.message ?? ''));
    const { code, out } = await migration.done;
    assert.equal(code, 0, 'a migração falhou: ' + out);
    return { admin, ana, bruno, env };
  } catch (e) {
    // Solta a transação antiga e encerra a migração antes de apagar o banco, para nada ficar ocupando o schema descartável.
    release.resolve();
    migration?.child.kill();
    await migration?.done.catch(() => {});
    await oldWriter;
    await env.cleanup();
    throw e;
  }
}

test('troca simultânea: excluir conta com a versão anterior em andamento termina e a migração entra depois, sem deadlock', { timeout: 240000 }, async () => {
  const { admin, ana, bruno, env } = await cutoverWithOldWriter({
    seedWriterWork: (db, user) => addInstallation(db, user),
    // Ordem da exclusão de conta da versão anterior (apps/api/src/account/account.controller.ts): instalações e depois a conta.
    oldSteps: {
      first: (tx, user) => tx.$executeRawUnsafe(`DELETE FROM "Installation" WHERE "userId" = $1`, user),
      second: (tx, user) => tx.$executeRawUnsafe(`DELETE FROM "User" WHERE "id" = $1`, user),
    },
  });
  try {
    assert.equal((await admin.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "User" WHERE "id" = $1`, ana))[0].n, 0, 'a conta excluída continua excluída');
    assert.equal((await admin.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "Company" WHERE "ownerId" = $1`, ana))[0].n, 0);
    const [kept] = await admin.$queryRawUnsafe(`SELECT count(c."id")::int AS companies, count(i."id")::int AS installations, count(i."id") FILTER (WHERE i."companyId" = c."id")::int AS inside FROM "User" u LEFT JOIN "Company" c ON c."ownerId" = u."id" LEFT JOIN "Installation" i ON i."userId" = u."id" WHERE u."id" = $1`, bruno);
    assert.deepEqual(kept, { companies: 1, installations: 1, inside: 1 });
  } finally {
    await env.cleanup();
  }
});

test('troca simultânea: excluir serviço REST com endpoints pela versão anterior termina e a migração entra depois, sem deadlock', { timeout: 240000 }, async () => {
  const { admin, bruno, env } = await cutoverWithOldWriter({
    seedWriterWork: async (db, user) => { await addService(db, user); },
    // Ordem de apps/api/src/rest-services/rest-services.service.ts: endpoints e depois o serviço.
    oldSteps: {
      first: (tx, user) => tx.$executeRawUnsafe(`DELETE FROM "RestEndpoint" WHERE "userId" = $1`, user),
      second: (tx, user) => tx.$executeRawUnsafe(`DELETE FROM "RestService" WHERE "userId" = $1`, user),
    },
  });
  try {
    assert.equal((await admin.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "RestService"`))[0].n, 0);
    assert.equal((await admin.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "RestEndpoint"`))[0].n, 0);
    const [{ n }] = await admin.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "Installation" i JOIN "Company" c ON c."id" = i."companyId" WHERE c."ownerId" = $1 AND i."userId" = $1`, bruno);
    assert.equal(n, 1, 'o preenchimento ainda vale para quem não estava na transação');
  } finally {
    await env.cleanup();
  }
});

test('troca simultânea: a fila de skills trava a conta e só depois lê SkillPackage; a migração espera a conta ficar livre, sem deadlock', { timeout: 240000 }, async () => {
  const { admin, ana, env } = await cutoverWithOldWriter({
    seedWriterWork: async () => {},
    // Ordem de queueImport em apps/api/src/skills/skills.service.ts: SELECT ... FOR UPDATE na conta e depois a leitura do pacote.
    oldSteps: {
      first: (tx, user) => tx.$queryRawUnsafe(`SELECT "id" FROM "User" WHERE "id" = $1 FOR UPDATE`, user),
      second: (tx) => tx.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "SkillPackage"`),
    },
  });
  try {
    const [row] = await admin.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "Company" WHERE "ownerId" = $1`, ana);
    assert.equal(row.n, 1, 'a conta que a transação antiga travou também recebeu a company');
  } finally {
    await env.cleanup();
  }
});

test('troca simultânea: renomear a company e excluir a conta ao mesmo tempo nunca fecham deadlock', { timeout: 240000 }, async () => {
  const env = await prepare();
  const deleter = env.client();
  globalThis.__plugwayPrisma = env.client(); // o core usa este cliente
  const core = require('../packages/core/dist');
  try {
    const migrated = await env.applyCompany().done;
    assert.equal(migrated.code, 0, migrated.out);
    for (let round = 0; round < 25; round++) {
      const user = randomUUID();
      await addUser(env.admin, user, 'rodada' + round);
      const [{ id: companyId }] = await env.admin.$queryRawUnsafe(`SELECT "id" FROM "Company" WHERE "ownerId" = $1`, user);
      const settled = await Promise.allSettled([
        core.renameCompany({ userId: user, companyId, role: 'owner' }, 'Nome ' + round),
        deleter.$executeRawUnsafe(`DELETE FROM "User" WHERE "id" = $1`, user),
      ]);
      assert.equal(settled[1].status, 'fulfilled', 'rodada ' + round + ': a exclusão da conta deve terminar: ' + settled[1].reason?.message);
      if (settled[0].status === 'rejected') assert.match(String(settled[0].reason?.message), /foreign key constraint|not found/i, 'rodada ' + round + ': a renomeação só pode ser recusada porque a conta saiu: ' + settled[0].reason?.message);
    }
  } finally {
    await env.cleanup();
  }
});

test('troca simultânea: gravar um recurso sem companyId e excluir a conta ao mesmo tempo nunca fecham deadlock', { timeout: 240000 }, async () => {
  const env = await prepare();
  const writer = env.client(), deleter = env.client();
  try {
    const migrated = await env.applyCompany().done;
    assert.equal(migrated.code, 0, migrated.out);
    for (let round = 0; round < 25; round++) {
      const user = randomUUID();
      await addUser(env.admin, user, 'recurso' + round);
      const settled = await Promise.allSettled([
        writer.$transaction((tx) => addInstallation(tx, user)),
        deleter.$transaction(async (tx) => {
          await tx.$executeRawUnsafe(`DELETE FROM "Installation" WHERE "userId" = $1`, user);
          await tx.$executeRawUnsafe(`DELETE FROM "User" WHERE "id" = $1`, user);
        }),
      ]);
      assert.equal(settled[1].status, 'fulfilled', 'rodada ' + round + ': a exclusão da conta deve terminar: ' + settled[1].reason?.message);
      if (settled[0].status === 'rejected') assert.match(String(settled[0].reason?.message), ACCOUNT_GONE, 'rodada ' + round + ': a gravação só pode ser recusada porque a conta saiu: ' + settled[0].reason?.message);
      const [{ n }] = await env.admin.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "Installation" WHERE "userId" = $1`, user);
      assert.equal(n, 0, 'rodada ' + round + ': nenhum recurso fica de uma conta excluída');
    }
  } finally {
    await env.cleanup();
  }
});

test('troca simultânea: trocar o dono da company enquanto outra transação grava um recurso do dono antigo não deixa o recurso na company do novo', { timeout: 240000 }, async () => {
  const env = await prepare();
  const t1Commit = deferred(), t2Commit = deferred();
  let first = Promise.resolve(null), second = Promise.resolve(null);
  try {
    const { admin } = env;
    const done = await env.applyCompany().done;
    assert.equal(done.code, 0, done.out);
    const ana = randomUUID(), xavier = randomUUID();
    await addUser(admin, ana, 'ana');
    await addUser(admin, xavier, 'xavier');
    const [{ id: company }] = await admin.$queryRawUnsafe(`SELECT "id" FROM "Company" WHERE "ownerId" = $1`, ana);

    const writerApp = 'writer_' + env.migrationApp;
    const t1 = env.client(), t2 = env.client(writerApp);
    const t1Ready = deferred(), t2Insert = deferred();
    // Transação 1: a company da ana passa para o xavier e a ana ganha outra, tudo no mesmo commit.
    first = t1.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`DELETE FROM "Company" WHERE "ownerId" = $1`, xavier);
      await tx.$executeRawUnsafe(`UPDATE "Company" SET "ownerId" = $1 WHERE "id" = $2`, xavier, company);
      await tx.$executeRawUnsafe(`INSERT INTO "Company" ("id","ownerId","name","updatedAt") VALUES ($1,$2,'Nova',now())`, randomUUID(), ana);
      t1Ready.resolve();
      await t1Commit.promise;
    }, { timeout: 120000, maxWait: 20000 }).then(() => null, (e) => e);
    await t1Ready.promise;

    // Transação 2: grava um recurso da ana sem companyId, como a versão anterior; só confirma depois da transação 1.
    second = t2.$transaction(async (tx) => {
      try {
        await tx.$executeRawUnsafe(`INSERT INTO "Installation" ("id","userId","slug","name","transport","config","updatedAt") VALUES ($1,$2,'github','GitHub','http'::"Transport",'x',now())`, randomUUID(), ana);
        t2Insert.resolve(null);
      } catch (e) {
        t2Insert.resolve(e);
        throw e;
      }
      await t2Commit.promise;
    }, { timeout: 120000, maxWait: 20000 }).then(() => null, (e) => e);

    // A chave estrangeira composta trava a company da ana, que a transação 1 está trocando: o INSERT precisa ser visto esperando.
    await until(isWaiting(admin, writerApp), 'o INSERT da transação 2 esperando a troca de dono', 15000);
    t1Commit.resolve();
    assert.equal(await first, null, 'a troca de dono deve confirmar');
    const insertError = await t2Insert.promise;
    t2Commit.resolve();
    await second;
    assert.notEqual(insertError, null, 'o recurso da ana não pode entrar numa company que passou a ser do xavier');

    const [{ n: strayed }] = await admin.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "Installation" i JOIN "Company" c ON c."id" = i."companyId" WHERE c."ownerId" <> i."userId"`);
    assert.equal(strayed, 0, 'um recurso ficou na company de outro dono');
    assert.match(insertError.message, /company_owner_fkey/, 'a recusa deve ser a da chave composta da company: ' + insertError.message);
    const [{ n: stillHers }] = await admin.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "Company" WHERE "ownerId" = $1`, ana);
    assert.equal(stillHers, 1, 'a ana termina com exatamente uma company');
  } finally {
    // As duas transações são soltas e esperadas antes de o schema sair, mesmo quando uma asserção falhou antes disso.
    t1Commit.resolve();
    t2Commit.resolve();
    await first;
    await second;
    await env.cleanup();
  }
});

test('troca simultânea: gravar uma instalação que espera o índice de slug da exclusão da conta não fecha deadlock', { timeout: 240000 }, async () => {
  const env = await prepare();
  const writerApp = 'writer_' + env.migrationApp;
  const writer = env.client(writerApp), deleter = env.client();
  const deleterHolds = deferred(), deleterGo = deferred();
  let deletion = Promise.resolve(null), insertion = Promise.resolve(null);
  try {
    const { admin } = env;
    const migrated = await env.applyCompany().done;
    assert.equal(migrated.code, 0, migrated.out);
    const ana = randomUUID();
    await addUser(admin, ana, 'ana');
    await addInstallation(admin, ana);
    // A exclusão da conta apaga as instalações e só depois a conta (apps/api/src/account/account.controller.ts); fica com a
    // instalação "github" apagada e não confirmada.
    deletion = deleter.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`DELETE FROM "Installation" WHERE "userId" = $1`, ana);
      deleterHolds.resolve();
      await deleterGo.promise;
      await tx.$executeRawUnsafe(`DELETE FROM "User" WHERE "id" = $1`, ana);
    }, { timeout: 120000, maxWait: 20000 }).then(() => null, (e) => e);
    await deleterHolds.promise;
    // A mesma conta grava de novo o slug "github" sem companyId, como a versão anterior: o INSERT espera pelo índice único da exclusão.
    insertion = writer.$transaction((tx) => addInstallation(tx, ana), { timeout: 120000, maxWait: 20000 }).then(() => null, (e) => e);
    await until(isWaiting(admin, writerApp), 'o INSERT esperando o índice único do slug');
    deleterGo.resolve();
    const deleted = await deletion;
    assert.equal(deleted, null, 'a exclusão da conta deve terminar: ' + deleted?.message);
    const inserted = await insertion;
    assert.notEqual(inserted, null, 'a conta já saiu: a gravação não pode ter entrado');
    assert.match(String(inserted.message), ACCOUNT_GONE, 'a gravação só pode ser recusada porque a conta saiu: ' + inserted.message);
    assert.equal((await admin.$queryRawUnsafe(`SELECT count(*)::int AS n FROM "Installation" WHERE "userId" = $1`, ana))[0].n, 0);
  } finally {
    deleterGo.resolve();
    await deletion;
    await insertion;
    await env.cleanup();
  }
});
