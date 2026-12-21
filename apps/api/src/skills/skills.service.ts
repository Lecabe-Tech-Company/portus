import {
  BadRequestException, ConflictException, Injectable, Logger, NotFoundException,
  ServiceUnavailableException, StreamableFile,
} from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import {
  authorizedSkillArtifact, getSkillFile, getSkillObjectStream, isSkillR2Enabled, prisma, sha256,
  SkillFileError, uploadSkillObject, type Prisma, type SkillArtifact,
} from '@plugway/core';
import { randomUUID } from 'node:crypto';
import { link, mkdir, open, rm } from 'node:fs/promises';
import { join, posix } from 'node:path';
import type { Response } from 'express';
import { z } from 'zod';
import { RedisService } from '../common/redis.service';
import { buildSkillImport, SkillImportError } from './importer';
import { parseSource, sourceKeyOf } from './importer-source';
import type { PublishSkills, RecordSkillCheck } from './skills.controller';

type BuiltPackage = Awaited<ReturnType<typeof buildSkillImport>>;
type Manifest = Pick<BuiltPackage, 'skills' | 'artifacts'>;
const packageFields = { id: true, sourceKey: true, source: true, name: true, publishedRevisionId: true, publicationVersion: true } as const;
const jobFields = { id: true, status: true, packageId: true, revisionId: true, error: true, plugin: true } as const;
const ticketPayload = z.object({
  grantId: z.string().uuid(), userId: z.string().uuid(), skillId: z.string().uuid(),
  revisionId: z.string().uuid(), sha256: z.string().regex(/^[0-9a-f]{64}$/),
  file: z.string().min(1).max(650).optional(),
});
const LEASE_MS = 18 * 60_000;
const notFound = () => new NotFoundException('Recurso não encontrado');
function manifestOf(json: Prisma.JsonValue) {
  return json as unknown as Manifest;
}

async function downloadFile(artifact: SkillArtifact, path: string) {
  const file = await getSkillFile(artifact, path).catch((error: unknown) => {
    if (error instanceof SkillFileError) {
      if (error.code === 'BUSY' || error.code === 'UNAVAILABLE') throw new ServiceUnavailableException('Distribuição indisponível');
      throw notFound();
    }
    throw error;
  });
  // O ticket vincula o caminho canônico completo, mesmo que o catálogo aceite nomes curtos.
  if (file.path !== path) throw notFound();
  const name = encodeURIComponent(posix.basename(path)).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  return new StreamableFile(file.bytes, {
    length: file.size, type: 'application/octet-stream', disposition: `attachment; filename="skill-file"; filename*=UTF-8''${name}`,
  });
}

@Injectable()
export class SkillsService {
  private readonly log = new Logger('Skills');
  private readonly directory = process.env.SKILL_ARTIFACT_DIR || '/var/lib/plugway/skills';
  private working = false;
  constructor(private readonly redis: RedisService) {}

  enqueue(userId: string, source: string, plugin = false) {
    return this.queueImport(userId, { source, plugin });
  }

  update(userId: string, packageId: string, source?: string) {
    return this.queueImport(userId, { source, packageId });
  }

  private async queueImport(userId: string, input: { source?: string; packageId?: string; plugin?: boolean }) {
    const { packageId } = input;
    const job = await prisma.$transaction(async tx => {
      // Serializa submissões simultâneas da mesma conta.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
      const pkg = packageId ? await tx.skillPackage.findFirst({
        where: { id: packageId, userId }, select: { source: true, sourceKey: true },
      }) : null;
      if (packageId && !pkg) throw notFound();
      const source = input.source ?? pkg?.source;
      const plugin = pkg ? pkg.sourceKey.startsWith('plugin:') : input.plugin ?? false;
      if (!source) throw new BadRequestException('Informe a origem deste pacote para atualizá-lo.');
      try {
        const sourceKey = sourceKeyOf(parseSource(source, plugin), plugin);
        if (pkg && sourceKey !== pkg.sourceKey) {
          throw new BadRequestException('A origem precisa apontar para o mesmo repositório e pasta deste pacote.');
        }
      } catch (err) {
        if (err instanceof SkillImportError) throw new BadRequestException(err.message);
        throw err;
      }
      const active = await tx.skillImportJob.findFirst({
        where: { userId, status: { in: ['queued', 'running'] } }, select: { ...jobFields, source: true },
      });
      if (active) {
        if (active.source !== source || active.plugin !== plugin) throw new ConflictException('Aguarde a importação em andamento');
        return { id: active.id, status: active.status };
      }
      return tx.skillImportJob.create({ data: { userId, source, plugin, status: 'queued' }, select: { id: true, status: true } });
    });
    void this.runNext();
    return job;
  }

  async job(userId: string, id: string) {
    const job = await prisma.skillImportJob.findFirst({ where: { id, userId }, select: { ...jobFields, source: true } });
    if (!job) throw notFound();
    return job;
  }

  @Interval(5000)
  async runNext() {
    if (this.working) return;
    this.working = true;
    try {
      const available = { OR: [{ status: 'queued' }, { status: 'running', leaseUntil: { lte: new Date() } }] };
      const job = await prisma.skillImportJob.findFirst({ where: available, orderBy: { createdAt: 'asc' } });
      if (!job) return;
      const attemptId = randomUUID();
      const owned = { id: job.id, attemptId, status: 'running' };
      const claim = await prisma.skillImportJob.updateMany({
        where: { ...available, id: job.id },
        data: { status: 'running', attemptId, leaseUntil: new Date(Date.now() + LEASE_MS) },
      });
      if (!claim.count) return;
      let staging: string | undefined;
      try {
        await mkdir(this.directory, { recursive: true, mode: 0o700 });
        if (job.attemptId && z.string().uuid().safeParse(job.attemptId).success) {
          await rm(join(this.directory, 'import-' + job.attemptId), { recursive: true, force: true });
        }
        staging = join(this.directory, 'import-' + attemptId);
        await mkdir(staging, { mode: 0o700 });
        // Keep grants tied to their original path across moves, splits and rollbacks.
        const sourceKey = sourceKeyOf(parseSource(job.source, job.plugin), job.plugin);
        const previousSkills = job.plugin ? [] : await prisma.$queryRaw<{ key: string; sourcePath: string | null; commit: string | null }[]>`
          SELECT DISTINCT meta.key, meta."sourcePath",
            CASE WHEN meta."sourcePath" IS NULL THEN r.provenance ->> 'commit' END AS commit
          FROM "SkillPackage" p JOIN "SkillRevision" r ON r."packageId" = p.id
          CROSS JOIN LATERAL jsonb_to_recordset(r.manifest -> 'skills') AS meta(key text, "sourcePath" text)
          WHERE p."userId" = ${job.userId} AND p."sourceKey" = ${sourceKey}`;
        const result = await buildSkillImport(job.source, staging, previousSkills, job.plugin);
        const useR2 = isSkillR2Enabled();
        for (const artifact of result.artifacts) {
          if (artifact.filename !== artifact.sha256 + '.zip' || !/^[a-f0-9]{64}$/.test(artifact.sha256)) {
            throw new Error('Identificador de distribuição inválido');
          }
          if (useR2) {
            const renewed = await prisma.skillImportJob.updateMany({
              where: owned,
              data: { leaseUntil: new Date(Date.now() + LEASE_MS) },
            });
            if (!renewed.count) return;
            await uploadSkillObject(join(staging, artifact.filename), artifact.filename, artifact.size, {
              signal: AbortSignal.timeout(15 * 60_000),
            });
          } else {
            // O link é atômico no mesmo volume e nunca substitui um arquivo em uso.
            try { await link(join(staging, artifact.filename), join(this.directory, artifact.filename)); }
            catch (err) { if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err; }
          }
        }
        await prisma.$transaction(async tx => {
          const fence = await tx.skillImportJob.updateMany({ where: owned, data: { leaseUntil: null } });
          if (!fence.count) return;
          const pkg = await tx.skillPackage.upsert({
            where: { userId_sourceKey: { userId: job.userId, sourceKey: result.sourceKey } },
            create: { userId: job.userId, name: result.name, sourceKey: result.sourceKey, source: job.source },
            update: { name: result.name, source: job.source },
          });
          await tx.skill.createMany({ data: result.skills.map(s => ({ packageId: pkg.id, key: s.key })), skipDuplicates: true });
          const revision = await tx.skillRevision.upsert({
            where: { packageId_revision: { packageId: pkg.id, revision: result.revision } }, update: {},
            create: {
              packageId: pkg.id, revision: result.revision, provenance: result.provenance,
              manifest: { skills: result.skills, artifacts: result.artifacts } as unknown as Prisma.InputJsonValue,
            },
            select: { id: true },
          });
          await tx.skillImportJob.update({
            where: { id: job.id }, data: { status: 'ready', packageId: pkg.id, revisionId: revision.id, attemptId: null },
          });
        });
      } catch (err) {
        const error = err instanceof SkillImportError ? err.message : 'Não foi possível preparar a distribuição';
        await prisma.skillImportJob.updateMany({ where: owned, data: { status: 'failed', error, leaseUntil: null, attemptId: null } });
        this.log.warn('Importação de skills falhou: ' + job.id);
      } finally {
        if (staging) await rm(staging, { recursive: true, force: true });
      }
    } catch {
      this.log.error('Falha ao processar a fila de skills');
    } finally {
      this.working = false;
    }
  }

  packages(userId: string) {
    return prisma.skillPackage.findMany({ where: { userId }, select: packageFields, orderBy: { name: 'asc' } });
  }

  async detail(userId: string, id: string) {
    const pkg = await prisma.skillPackage.findFirst({
      where: { id, userId },
      select: { ...packageFields, skills: true, revisions: { orderBy: { createdAt: 'desc' }, include: { checks: { orderBy: { createdAt: 'desc' } } } } },
    });
    if (!pkg) throw notFound();
    const ids = new Map(pkg.skills.map(s => [s.key, s.id]));
    const { skills: _identities, revisions, ...summary } = pkg;
    return { ...summary, revisions: revisions.map(row => {
      const { skills, artifacts } = manifestOf(row.manifest);
      return {
        id: row.id, revision: row.revision, createdAt: row.createdAt, provenance: row.provenance,
        selectedSkillIds: row.selectedSkillIds, publishedAt: row.publishedAt, checks: row.checks,
        skills: skills.map(({ key, name, description, dependencies, explicitOnly, sourcePath, plugin }) => ({
          id: ids.get(key), key, name, description, dependencies, explicitOnly, sourcePath, plugin,
        })),
        artifacts: artifacts.map(({ client, platform, skillKeys, requiresInstaller, instructions, size, sha256 }) => ({ client, platform, skillKeys, requiresInstaller, instructions, size, sha256 })),
      };
    }) };
  }

  async publish(userId: string, packageId: string, input: PublishSkills) {
    const ids = [...new Set(input.skillIds)];
    return prisma.$transaction(async tx => {
      const row = await tx.skillRevision.findFirst({
        where: { id: input.revisionId, packageId, package: { userId } },
        select: { id: true, manifest: true, package: { select: { skills: true } } },
      });
      if (!row) throw notFound();
      const definitions = manifestOf(row.manifest).skills;
      const selected = new Set(row.package.skills.filter(s => ids.includes(s.id)).map(s => s.key));
      if (selected.size !== ids.length || definitions.filter(s => selected.has(s.key)).length !== ids.length) {
        throw new BadRequestException('A seleção contém uma skill fora da revisão');
      }
      const missing = new Set(definitions.filter(s => selected.has(s.key)).flatMap(s => s.dependencies).filter(d => !selected.has(d)));
      if (missing.size) throw new BadRequestException('Inclua as dependências da seleção: ' + [...missing].join(', '));
      const change = await tx.skillPackage.updateMany({
        where: { id: packageId, userId, publishedRevisionId: input.expectedRevisionId, publicationVersion: input.expectedPublicationVersion },
        data: { publishedRevisionId: row.id, publicationVersion: { increment: 1 } },
      });
      if (!change.count) throw new ConflictException('A publicação mudou. Recarregue o pacote.');
      await tx.skillRevision.update({ where: { id: row.id }, data: { publishedAt: new Date(), selectedSkillIds: ids } });
      return { publishedRevisionId: row.id, publicationVersion: input.expectedPublicationVersion + 1 };
    });
  }

  async check(userId: string, revisionId: string, input: RecordSkillCheck) {
    if (!await prisma.skillRevision.findFirst({ where: { id: revisionId, package: { userId } }, select: { id: true } })) throw notFound();
    return prisma.skillCheck.create({ data: { revisionId, ...input } });
  }

  async download(ticket: string, response: Response) {
    if (!/^(?:f_)?[A-Za-z0-9_-]{43}$/.test(ticket)) throw notFound();
    const raw = await this.redis.client.get('skill:download:' + sha256(ticket));
    if (!raw) throw notFound();
    let payload: unknown;
    try { payload = JSON.parse(raw); } catch { throw notFound(); }
    const parsed = ticketPayload.safeParse(payload);
    if (!parsed.success) throw notFound();
    const decoded = parsed.data;
    const isFileTicket = ticket.length === 45 && ticket.startsWith('f_');
    if (isFileTicket !== (decoded.file !== undefined)) throw notFound();
    const access = await authorizedSkillArtifact(
      { grantId: decoded.grantId, userId: decoded.userId }, decoded.skillId, decoded.revisionId, { sha256: decoded.sha256 },
    );
    if (!access || access.missing.length) throw notFound();
    const { artifact } = access;
    if (artifact.filename !== decoded.sha256 + '.zip') throw notFound();
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (decoded.file !== undefined) return downloadFile(artifact, decoded.file);
    return this.streamArtifact(artifact);
  }

  async downloadArtifact(userId: string, revisionId: string, hash: string) {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw notFound();
    const revision = await prisma.skillRevision.findFirst({
      where: { id: revisionId, package: { userId } }, select: { manifest: true },
    });
    const artifact = revision && manifestOf(revision.manifest).artifacts.find(a => a.sha256 === hash);
    if (!artifact || artifact.filename !== hash + '.zip') throw notFound();
    return this.streamArtifact(artifact);
  }

  private async streamArtifact(artifact: SkillArtifact) {
    if (isSkillR2Enabled()) {
      const remote = await getSkillObjectStream(artifact.filename).catch(() => {
        throw new ServiceUnavailableException('Distribuição indisponível');
      });
      if (remote) {
        if (remote.size !== artifact.size) {
          remote.stream.destroy();
          throw new ServiceUnavailableException('Distribuição incompleta');
        }
        return new StreamableFile(remote.stream, {
          length: remote.size, type: 'application/zip', disposition: 'attachment; filename="skill.zip"',
        });
      }
    }
    const path = join(this.directory, artifact.filename);
    const handle = await open(path, 'r').catch(() => { throw new ServiceUnavailableException('Distribuição indisponível'); });
    try {
      const meta = await handle.stat();
      if (!meta.isFile() || meta.size !== artifact.size) throw new ServiceUnavailableException('Distribuição incompleta');
      return new StreamableFile(handle.createReadStream(), {
        length: meta.size, type: 'application/zip', disposition: 'attachment; filename="skill.zip"',
      });
    } catch (error) {
      await handle.close();
      throw error;
    }
  }
}
