// Opt in with PLUGWAY_VERIFY_SKILL_BACKUP=1. Docker image: postgres:17-alpine.
// The only PostgreSQL target is a new, network-isolated container. No application environment is read.
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const { cp, mkdir, mkdtemp, readFile, readdir, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');
const { saveBundle } = require('../apps/api/dist/skills/importer-archive');

function docker(args, input) {
  const result = spawnSync('docker', args, { input, encoding: 'utf8', timeout: 60000, windowsHide: true });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  return result.stdout.trim();
}

test('a quiescent catalog dump and artifact backup restore the published revision and its granted bytes', {
  skip: process.env.PLUGWAY_VERIFY_SKILL_BACKUP !== '1', timeout:120000,
}, async t => {
  const tmp = await mkdtemp(join(tmpdir(),'plugway-backup-'));
  t.after(() => rm(tmp,{recursive:true,force:true}));
  const name = 'plugway-backup-test-' + randomUUID();
  const container = docker(['run','-d','--rm','--network','none','--name',name,
    '--tmpfs','/var/lib/postgresql/data','-e','POSTGRES_PASSWORD=disposable','postgres:17-alpine']);
  assert.match(container,/^[a-f0-9]{64}$/);
  t.after(() => docker(['stop','-t','0',container]));
  const exec = (...cmd) => docker(['exec',container,...cmd]);
  const psql = (db,sql) => docker(['exec','-i',container,'psql','-XAtq','-v','ON_ERROR_STOP=1','-U','postgres','-d',db],sql);
  for (let attempt=0;;attempt++) {
    // The entrypoint first starts a temporary server over a socket; wait for the final TCP listener.
    if (spawnSync('docker',['exec',container,'pg_isready','-h','127.0.0.1','-U','postgres']).status===0) break;
    assert(attempt < 40,'test PostgreSQL did not start'); await wait(500);
  }
  exec('createdb','-U','postgres','fixture');
  const migrationPath = join(__dirname,'../packages/core/prisma/migrations');
  const dirs = (await readdir(migrationPath,{withFileTypes:true})).filter(d=>d.isDirectory()).map(d=>d.name).sort();
  let migrations = '';
  for (const dir of dirs) migrations += await readFile(join(migrationPath,dir,'migration.sql'),'utf8') + '\n';
  psql('fixture',migrations);
  const live = join(tmp,'live'), backup = join(tmp,'backup');
  await mkdir(backup);
  const zip = await saveBundle(new Map([['SKILL.md',{data:Buffer.from('backup-fixture'),mode:0o644}]]),live);
  const manifest = JSON.stringify({skills:[{key:'backup',name:'backup',body:'fixture',references:{},dependencies:[],description:'fixture',explicitOnly:false}],
    artifacts:[{...zip,skillKeys:['backup'],client:'any',platform:'any',requiresInstaller:false,instructions:''}]});
  psql('fixture',`
    BEGIN;
    INSERT INTO "User" (id,email,name,"passwordHash","updatedAt") VALUES ('u','backup@example.test','Fixture','fixture',now());
    INSERT INTO "SkillPackage" (id,"userId","sourceKey",name,"updatedAt") VALUES ('p','u','github:example/backup','Backup',now());
    INSERT INTO "Skill" (id,"packageId",key) VALUES ('s','p','backup');
    INSERT INTO "SkillRevision" (id,"packageId",revision,provenance,manifest,"selectedSkillIds","publishedAt")
      VALUES ('r','p','v1','{}',$$${manifest}$$::jsonb,ARRAY['s'],now());
    UPDATE "SkillPackage" SET "publishedRevisionId"='r' WHERE id='p';
    INSERT INTO "AccessGrant" (id,"userId",type,name,"tokenPrefix","tokenHash") VALUES ('g','u','token','Backup','fixture','fixture');
    INSERT INTO "AccessGrantSkill" ("grantId","skillId") VALUES ('g','s');
    COMMIT;`);

  // No writers between this snapshot and the artifact copy. Redis tickets are transient.
  exec('pg_dump','-U','postgres','-Fc','-f','/tmp/catalog.dump','fixture');
  docker(['cp',container+':/tmp/catalog.dump',join(backup,'catalog.dump')]);
  await cp(live,join(backup,'artifacts'),{recursive:true});
  const restored = join(tmp,'restored');
  await cp(join(backup,'artifacts'),restored,{recursive:true});
  docker(['cp',join(backup,'catalog.dump'),container+':/tmp/restore.dump']);
  exec('createdb','-U','postgres','restored');
  exec('pg_restore','--exit-on-error','-U','postgres','-d','restored','/tmp/restore.dump');
  const result = JSON.parse(psql('restored',`
    SELECT json_build_object('revision',r.revision,'file',r.manifest->'artifacts'->0)
    FROM "SkillPackage" p JOIN "SkillRevision" r ON r.id=p."publishedRevisionId"
    JOIN "Skill" s ON s."packageId"=p.id AND s.id=ANY(r."selectedSkillIds")
    JOIN "AccessGrantSkill" gs ON gs."skillId"=s.id JOIN "AccessGrant" g ON g.id=gs."grantId"
    WHERE g.id='g' AND g."userId"=p."userId" AND g."revokedAt" IS NULL;`));
  assert.equal(result.revision,'v1');
  const bytes = await readFile(join(restored,result.file.filename));
  assert.equal(bytes.length,result.file.size);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),result.file.sha256);
  assert.deepEqual(bytes,await readFile(join(live,zip.filename)));
});
