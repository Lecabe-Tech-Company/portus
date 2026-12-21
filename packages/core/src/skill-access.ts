import { prisma } from './db';
import { Prisma } from '@prisma/client';

export interface SkillEntry {
  key: string;
  name: string;
  description: string;
  sourcePath?: string;
  body: string;
  references: Record<string, string>;
  dependencies: string[];
  explicitOnly: boolean;
  aliases?: string[];
  plugin?: PluginTarget[];
}

export interface PluginTarget {
  client: 'codex' | 'claude-code';
  name: string;
  manifestPath: string;
}

export interface SkillArtifact {
  filename: string;
  sha256: string;
  size: number;
  manifestSha256?: string;
  client: string;
  platform: string;
  skillKeys: string[];
  instructions: string;
  requiresInstaller: boolean;
}

interface Manifest {
  skills: SkillEntry[];
  artifacts: SkillArtifact[];
}

export interface SkillAccess {
  userId: string;
  grantId: string;
}

function grantSkills(ctx: SkillAccess): Prisma.SkillWhereInput {
  const now = new Date();
  return { grants: { some: { grantId: ctx.grantId, grant: {
    userId: ctx.userId, revokedAt: null, user: { suspendedAt: null },
    AND: [
      { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      { OR: [{ type: 'token' }, { accessExpiresAt: { gt: now } }] },
    ],
  } } } };
}

interface SkillSummary {
  id: string;
  slug: string;
  name: string;
  description: string;
  sourcePath: string | null;
  packageName: string;
  packageId: string;
  revisionId: string;
  dependencies: string[];
  explicitOnly: boolean;
  aliases: string[];
  plugin: PluginTarget[] | null;
}

export async function publishedSkills(userId: string, ctx?: SkillAccess) {
  const permission = ctx ? Prisma.sql`
    JOIN "AccessGrantSkill" gs ON gs."skillId" = s.id AND gs."grantId" = ${ctx.grantId}
    JOIN "AccessGrant" g ON g.id = gs."grantId" AND g."userId" = p."userId" AND g."userId" = ${ctx.userId}
    JOIN "User" u ON u.id = g."userId" AND u."suspendedAt" IS NULL
      AND g."revokedAt" IS NULL AND (g."expiresAt" IS NULL OR g."expiresAt" > CURRENT_TIMESTAMP)
      AND (g.type = 'token' OR g."accessExpiresAt" > CURRENT_TIMESTAMP)` : Prisma.empty;
  // Project metadata inside Postgres so discovery never transports bodies, reference files or artifact manifests.
  return prisma.$queryRaw<SkillSummary[]>`
    SELECT s.id, s.key AS slug, meta.name, meta.description, meta."sourcePath", p.name AS "packageName",
           p.id AS "packageId", r.id AS "revisionId", COALESCE(meta.dependencies, '[]'::jsonb) AS dependencies,
           COALESCE(meta."explicitOnly", false) AS "explicitOnly", COALESCE(meta.aliases, '[]'::jsonb) AS aliases, meta.plugin
    FROM "SkillPackage" p
    JOIN "SkillRevision" r ON r.id = p."publishedRevisionId" AND r."packageId" = p.id
    CROSS JOIN LATERAL jsonb_to_recordset(r.manifest -> 'skills') AS meta(
      key text, name text, description text, "sourcePath" text, dependencies jsonb, "explicitOnly" boolean, aliases jsonb, plugin jsonb)
    JOIN "Skill" s ON s."packageId" = p.id AND s.key = meta.key AND s.id = ANY(r."selectedSkillIds")
    ${permission}
    WHERE p."userId" = ${userId}
    ORDER BY p.name, s.key`;
}

// shortcut: cache por contagem (16 revisões, até ~8 MiB cada); trocar por limite em bytes se a memória do mcp apertar.
const MANIFEST_CACHE = 16;
const manifests = new Map<string, Manifest>();

/** A revisão é imutável: o manifesto pode ficar em cache. A autorização continua no banco a cada chamada. */
async function revisionManifest(revisionId: string): Promise<Manifest | null> {
  const hit = manifests.get(revisionId);
  if (hit) {
    manifests.delete(revisionId);
    manifests.set(revisionId, hit);
    return hit;
  }
  const row = await prisma.skillRevision.findUnique({ where: { id: revisionId }, select: { manifest: true } });
  if (!row) return null;
  const manifest = row.manifest as unknown as Manifest;
  manifests.set(revisionId, manifest);
  if (manifests.size > MANIFEST_CACHE) manifests.delete(manifests.keys().next().value!);
  return manifest;
}

export async function authorizedSkill(ctx: SkillAccess, skillId: string, revisionId: string) {
  const rows = await prisma.skillRevision.findFirst({
    where: { id: revisionId, publishedAt: { not: null }, selectedSkillIds: { has: skillId }, package: {
      userId: ctx.userId, skills: { some: { id: skillId, ...grantSkills(ctx) } },
    } },
    select: { id: true, selectedSkillIds: true, package: { select: {
      id: true, name: true, publishedRevision: { select: { selectedSkillIds: true } },
      skills: { where: grantSkills(ctx), select: { id: true, key: true } },
    } } },
  });
  if (!rows) return null;
  const current = new Set(rows.package.publishedRevision?.selectedSkillIds);
  const selected = new Set(rows.selectedSkillIds);
  const allowed = rows.package.skills.filter((s) => current.has(s.id) && selected.has(s.id));
  const key = allowed.find((s) => s.id === skillId)?.key;
  const manifest = await revisionManifest(rows.id);
  if (!manifest) return null;
  const entry = manifest.skills.find((s) => s.key === key);
  if (!entry) return null;
  return { skill: entry, revision: rows.id, allowed, artifacts: manifest.artifacts, packageName: rows.package.name, packageId: rows.package.id };
}

export async function authorizedSkillArtifact(ctx: SkillAccess, skillId: string, revisionId: string,
  variant: { sha256?: string; client?: string; platform?: string; arch?: string }) {
  const found = await authorizedSkill(ctx, skillId, revisionId);
  if (!found) return null;
  const platform = variant.arch && variant.platform && !variant.platform.endsWith('-' + variant.arch)
    ? variant.platform + '-' + variant.arch : variant.platform;
  const matches = found.artifacts.filter((a) => a.skillKeys.includes(found.skill.key) &&
    (!variant.sha256 || a.sha256 === variant.sha256) &&
    (!variant.client || a.client === 'any' || a.client === variant.client) &&
    (!platform || a.platform === 'any' || a.platform === platform));
  const specificity = (a: SkillArtifact) => Number(a.client === variant.client) + Number(a.platform === platform);
  matches.sort((a, b) => specificity(b) - specificity(a));
  const artifact = matches[0];
  if (!artifact || matches.some((a) => specificity(a) === specificity(artifact) && a.sha256 !== artifact.sha256)) return null;
  const allowed = new Set(found.allowed.map((s) => s.key));
  const sameBytes = found.artifacts.filter((a) => a.sha256 === artifact.sha256);
  const missing = [...new Set(sameBytes.flatMap((a) => a.skillKeys).filter((k) => !allowed.has(k)))];
  return { artifact, revision: found.revision, skill: found.skill, missing, packageId: found.packageId };
}
