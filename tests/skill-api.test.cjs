const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');

assert.equal(process.env.PLUGWAY_TEST_DISPOSABLE, '1');
assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.DATABASE_URL, 'postgresql://plugway_test:plugway_test@127.0.0.1:55432/plugway_test');
assert.equal(process.env.REDIS_URL, 'redis://127.0.0.1:56379');
const { prisma: db, sha256, randomToken } = require('../packages/core/dist');
const { SkillsService } = require('../apps/api/dist/skills/skills.service');
const importer = require('../apps/api/dist/skills/importer');
const { Redis } = require('ioredis');
const httpError = (status) => e => e.getStatus?.() === status;

test('imports recover after restart and publish atomically; the download rechecks the full distribution grant', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'plugway-skill-api-'));
  const previousDir = process.env.SKILL_ARTIFACT_DIR;
  process.env.SKILL_ARTIFACT_DIR = dir;
  const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1 });
  const svc = new SkillsService({ client: redis });
  const user = await db.user.create({ data: { name: 'Skills', email: randomUUID() + '@example.test', passwordHash: 'fixture' } });
  const fixture = Buffer.from('private test distribution');
  const hash = createHash('sha256').update(fixture).digest('hex');
  const source = 'https://github.com/fixture/kit';
  const broken = 'https://github.com/fixture/missing';
  const ticket = randomToken(32);
  t.after(async () => {
    await db.user.delete({ where: { id: user.id } });
    await redis.del('skill:download:' + sha256(ticket));
    redis.disconnect();
    await db.$disconnect();
    await rm(dir, { recursive: true, force: true });
    if (previousDir === undefined) delete process.env.SKILL_ARTIFACT_DIR;
    else process.env.SKILL_ARTIFACT_DIR = previousDir;
  });
  let version = 'r1';
  let previousSkills;
  const skill = key => ({ key, name: key, description: 'fixture', body: 'body', references: {}, dependencies: [], explicitOnly: false });
  t.mock.method(importer, 'buildSkillImport', async (source, stage, history) => {
    previousSkills = history;
    if (source === broken) throw new importer.SkillImportError('Origem inválida');
    await writeFile(join(stage, hash + '.zip'), fixture);
    return {
      name: 'Kit', sourceKey: 'github:fixture/kit', revision: version, provenance: { version, commit: '1'.repeat(40) },
      skills: [{ ...skill('review'), sourcePath: 'desktop/review/SKILL.md' }, skill('report')],
      artifacts: [{ filename: hash + '.zip', sha256: hash, size: fixture.length, client: 'any',
        platform: 'any', skillKeys: ['review', 'report'], instructions: 'Abra o pacote', requiresInstaller: false }],
    };
  });

  const abandoned = await db.skillImportJob.create({ data: { userId: user.id, status: 'running', source,
    attemptId: randomUUID(), leaseUntil: new Date(Date.now() - 1000) } });
  await svc.runNext();
  const first = await svc.job(user.id, abandoned.id);
  assert.equal(first.status, 'ready');
  const detail = await svc.detail(user.id, first.packageId);
  assert.equal(detail.publishedRevisionId, null);
  const [review, report] = detail.revisions[0].skills;
  assert.equal(review.name, 'review');
  const selection = [review.id, report.id];
  assert.equal(detail.publicationVersion, 0);
  const firstPublish = { revisionId: first.revisionId, expectedRevisionId: null, expectedPublicationVersion: 0, skillIds: selection };
  await assert.rejects(svc.publish(randomUUID(), detail.id, firstPublish), httpError(404));
  await svc.publish(user.id, detail.id, firstPublish);
  const attempts = await Promise.allSettled(selection.map(skillId => svc.publish(user.id, detail.id, {
    revisionId: first.revisionId, expectedRevisionId: first.revisionId, expectedPublicationVersion: 1, skillIds: [skillId],
  })));
  const winner = attempts.findIndex(attempt => attempt.status === 'fulfilled');
  assert(winner !== -1);
  assert.equal(attempts[1 - winner].status, 'rejected');
  assert(httpError(409)(attempts[1 - winner].reason));
  const afterRace = await svc.detail(user.id, detail.id);
  assert.equal(afterRace.publicationVersion, 2);
  assert.deepEqual(afterRace.revisions[0].selectedSkillIds, [selection[winner]]);
  const check = { client: 'codex', clientVersion: 'test', platform: 'win32-x64', action: 'review',
    status: 'passed', evidence: 'Fixture checked', installer: '' };
  await svc.check(user.id, first.revisionId, check);
  await assert.rejects(svc.check(randomUUID(), first.revisionId, check), httpError(404));

  async function importAgain(source) {
    const job = await svc.enqueue(user.id, source);
    for (let i = 0; i < 150; i++) {
      await svc.runNext(); // Drive the scheduled worker without a Nest interval in this test.
      const result = await svc.job(user.id, job.id);
      if (result.status === 'ready' || result.status === 'failed') return result;
      await delay(20);
    }
    throw new Error('Importação não terminou');
  }
  assert.equal((await importAgain(source)).revisionId, first.revisionId);
  assert.deepEqual(previousSkills.sort((a, b) => a.key.localeCompare(b.key)), [
    { key: 'report', sourcePath: null, commit: '1'.repeat(40) },
    { key: 'review', sourcePath: 'desktop/review/SKILL.md', commit: null },
  ]);
  await assert.rejects(svc.enqueue(user.id, 'invalid'), httpError(400));
  const failed = await importAgain(broken);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.source, broken);
  await assert.rejects(svc.job(randomUUID(), failed.id), httpError(404));
  version = 'r2';
  const second = await importAgain(source);
  assert.equal(second.status, 'ready');
  const publishSecond = { revisionId: second.revisionId, expectedRevisionId: first.revisionId, expectedPublicationVersion: 2, skillIds: selection };
  await assert.rejects(svc.publish(user.id, detail.id, { ...publishSecond, expectedRevisionId: null }), httpError(409));
  await svc.publish(user.id, detail.id, publishSecond);
  const updated = await svc.detail(user.id, detail.id);
  assert.equal(updated.revisions.find(r => r.id === second.revisionId).checks.length, 0);
  assert.equal(updated.revisions.find(r => r.id === first.revisionId).checks[0].evidence, check.evidence);
  await svc.publish(user.id, detail.id, { revisionId: first.revisionId, expectedRevisionId: second.revisionId, expectedPublicationVersion: 3, skillIds: selection });
  await assert.rejects(svc.publish(user.id, detail.id, publishSecond), httpError(409));

  const grant = await db.accessGrant.create({ data: { userId: user.id, type: 'token', name: 'test',
    tokenPrefix: 'test', tokenHash: sha256(randomUUID()), skills: { create: [{ skillId: review.id }] } } });
  const redisKey = 'skill:download:' + sha256(ticket);
  await redis.set(redisKey, JSON.stringify({ grantId: grant.id, userId: user.id, skillId: review.id, revisionId: first.revisionId, sha256: hash }), 'EX', 300);
  const response = { setHeader() {} };
  await assert.rejects(svc.download(ticket, response), httpError(404));
  await db.accessGrantSkill.create({ data: { grantId: grant.id, skillId: report.id } });
  const download = await svc.download(ticket, response);
  // The link can expire after the stream starts without truncating it.
  await redis.del(redisKey);
  const chunks = [];
  for await (const chunk of download.getStream()) chunks.push(chunk);
  assert.deepEqual(Buffer.concat(chunks), fixture);
  await assert.rejects(svc.download(ticket, response), httpError(404));
});
