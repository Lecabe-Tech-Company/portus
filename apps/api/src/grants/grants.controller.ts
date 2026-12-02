import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { configuredEndpointIds, publishedSkills, newAccessToken, Prisma, prisma, type GrantInstallationScope, type User } from '@plugway/core';
import { CurrentUser } from '../common/session';
import { ZodPipe } from '../common/zod';

export const grantScopeItemSchema = z.object({
  installationId: z.string().uuid(),
  /** null = todas as tools; array = apenas as tools especificadas. */
  allowedTools: z.array(z.string().trim().min(1).max(200)).max(2000).nullable().optional(),
  /** null = todos os endpoints REST da instalação; array = apenas os IDs listados (builtin). */
  allowedEndpoints: z.array(z.string().uuid()).max(500).nullable().optional(),
});

export const skillIdsSchema = z.array(z.string().uuid()).max(500).optional();

const createSchema = z.object({
  skillIds: skillIdsSchema,
  name: z.string().trim().min(1, 'Informe um nome').max(80),
  installationIds: z.array(z.string().uuid()).max(500).optional(),
  installations: z.array(grantScopeItemSchema).max(500).optional(),
  expiresInDays: z.number().int().min(1).max(3650).nullable().default(null),
  allowAdminTools: z.boolean().optional().default(false),
});
const updateSchema = z.object({
  skillIds: skillIdsSchema,
  name: z.string().trim().min(1).max(80).optional(),
  installationIds: z.array(z.string().uuid()).max(500).optional(),
  installations: z.array(grantScopeItemSchema).max(500).optional(),
  expiresAt: z.string().datetime().nullable().optional(),
  expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
  allowAdminTools: z.boolean().optional(),
});

export const grantInclude = {
  skills: { select: { skillId: true } },
  installations: {
    include: {
      installation: {
        select: {
          id: true,
          slug: true,
          name: true,
          transport: true,
          status: true,
          config: true,
          toolCache: { select: { tools: true } },
        },
      },
    },
  },
  oauthClient: { select: { clientId: true, metadata: true } },
} satisfies Prisma.AccessGrantInclude;

type EndpointMeta = { id: string; slug: string; enabled: boolean };

export function publicGrant(
  g: Prisma.AccessGrantGetPayload<{ include: typeof grantInclude }>,
  userEndpoints: EndpointMeta[] = [],
) {
  const meta = g.oauthClient?.metadata as { client_name?: string; client_uri?: string } | undefined;
  const slugById = new Map(userEndpoints.map((e) => [e.id, e.slug]));
  return {
    id: g.id,
    type: g.type,
    skillIds: g.skills.map((s) => s.skillId),
    name: g.name,
    tokenPrefix: g.tokenPrefix,
    clientName: meta?.client_name ?? null,
    lastUsedAt: g.lastUsedAt,
    expiresAt: g.expiresAt,
    revokedAt: g.revokedAt,
    allowAdminTools: g.allowAdminTools,
    createdAt: g.createdAt,
    installations: g.installations.map((row) => {
      const cached = (row.installation.toolCache?.tools as { name: string }[] | undefined) ?? [];
      const allowedTools = Array.isArray(row.allowedTools)
        ? (row.allowedTools as unknown[]).filter((t): t is string => typeof t === 'string')
        : null;
      const isBuiltin = row.installation.transport === 'builtin';
      const allowedEndpoints =
        isBuiltin && Array.isArray(row.allowedEndpoints)
          ? (row.allowedEndpoints as unknown[]).filter((id): id is string => typeof id === 'string')
          : null;
      let endpointCount: number | undefined;
      if (isBuiltin) {
        const instIds = configuredEndpointIds(row.installation);
        endpointCount = instIds
          ? userEndpoints.filter((e) => e.enabled && instIds.includes(e.id)).length
          : userEndpoints.filter((e) => e.enabled).length;
      }
      return {
        id: row.installation.id,
        slug: row.installation.slug,
        name: row.installation.name,
        transport: row.installation.transport,
        status: row.installation.status,
        toolCount: cached.length,
        allowedTools,
        ...(isBuiltin
          ? {
              endpointCount,
              allowedEndpoints,
              allowedEndpointSlugs: allowedEndpoints ? allowedEndpoints.map((id) => slugById.get(id)).filter((s): s is string => Boolean(s)) : null,
            }
          : {}),
      };
    }),
  };
}

export async function assertOwnInstallations(userId: string, ids: string[]) {
  const unique = [...new Set(ids)];
  const count = await prisma.installation.count({ where: { userId, id: { in: unique } } });
  if (count !== unique.length) {
    throw new BadRequestException({ message: 'Instalação inválida', fields: { installationIds: 'Instalação inválida' } });
  }
  return unique;
}

export async function normalizeSkillIds(userId: string, ids: string[] = []) {
  const unique = [...new Set(ids)];
  if (unique.length) {
    const count = await prisma.skill.count({ where: { id: { in: unique }, package: { userId } } });
    if (count !== unique.length) throw new BadRequestException({ message: 'Skill inválida', fields: { skillIds: 'Skill inválida' } });
  }
  return unique;
}

export async function normalizeGrantScopes(
  userId: string,
  input: { installations?: z.infer<typeof grantScopeItemSchema>[]; installationIds?: string[] },
): Promise<GrantInstallationScope[]> {
  const raw: GrantInstallationScope[] = input.installations
    ? input.installations.map((s) => ({
        installationId: s.installationId,
        allowedTools: s.allowedTools == null ? null : [...new Set(s.allowedTools)],
        allowedEndpoints: s.allowedEndpoints == null ? null : [...new Set(s.allowedEndpoints)],
      }))
    : (input.installationIds ?? []).map((installationId) => ({ installationId, allowedTools: null, allowedEndpoints: null }));

  const byId = new Map<string, GrantInstallationScope>();
  for (const s of raw) byId.set(s.installationId, s);
  const uniqueIds = [...byId.keys()];
  if (uniqueIds.length) await assertOwnInstallations(userId, uniqueIds);

  const allEndpointIds = [...new Set([...byId.values()].flatMap((s) => s.allowedEndpoints ?? []))];
  if (allEndpointIds.length) {
    const epCount = await prisma.restEndpoint.count({ where: { userId, id: { in: allEndpointIds } } });
    if (epCount !== allEndpointIds.length) {
      throw new BadRequestException({ message: 'Endpoint REST inválido', fields: { installations: 'Endpoint REST inválido' } });
    }
  }
  return [...byId.values()];
}

@Controller('grants')
export class GrantsController {
  private async userEndpoints(userId: string): Promise<EndpointMeta[]> {
    return prisma.restEndpoint.findMany({
      where: { userId },
      select: { id: true, slug: true, enabled: true },
      orderBy: { slug: 'asc' },
    });
  }

  @Get('skills')
  async skills(@CurrentUser() user: User) {
    return publishedSkills(user.id);
  }

  @Get()
  async list(@CurrentUser() user: User) {
    const since30d = new Date(Date.now() - 30 * 86400_000);
    const [rows, endpoints, callGroups] = await Promise.all([
      prisma.accessGrant.findMany({ where: { userId: user.id }, include: grantInclude, orderBy: { createdAt: 'desc' } }),
      this.userEndpoints(user.id),
      prisma.callLog.groupBy({
        by: ['grantId'],
        where: { userId: user.id, grantId: { not: null }, createdAt: { gte: since30d } },
        _count: true,
      }),
    ]);
    const callsByGrant = new Map(callGroups.map((g) => [g.grantId as string, g._count]));
    return rows.map((r) => ({ ...publicGrant(r, endpoints), calls30d: callsByGrant.get(r.id) ?? 0 }));
  }

  /** CU-10: o token aparece uma única vez nesta resposta. */
  @Post()
  async create(@CurrentUser() user: User, @Body(new ZodPipe(createSchema)) body: z.infer<typeof createSchema>) {
    const scopes = await normalizeGrantScopes(user.id, body);
    const skillIds = await normalizeSkillIds(user.id, body.skillIds);
    const { token, hash, display } = newAccessToken('token');
    const [g, endpoints] = await Promise.all([
      prisma.accessGrant.create({
        data: {
          userId: user.id,
          type: 'token',
          skills: { create: skillIds.map((skillId) => ({ skillId })) },
          name: body.name,
          tokenPrefix: display,
          tokenHash: hash,
          expiresAt: body.expiresInDays ? new Date(Date.now() + body.expiresInDays * 86400_000) : null,
          allowAdminTools: user.role === 'admin' && Boolean(body.allowAdminTools),
          installations: {
            create: scopes.map((s) => ({
              installationId: s.installationId,
              allowedTools: s.allowedTools == null ? Prisma.DbNull : s.allowedTools,
              allowedEndpoints: s.allowedEndpoints == null ? Prisma.DbNull : s.allowedEndpoints,
            })),
          },
        },
        include: grantInclude,
      }),
      this.userEndpoints(user.id),
    ]);
    return { grant: { ...publicGrant(g, endpoints), calls30d: 0 }, token };
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: User,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(updateSchema)) body: z.infer<typeof updateSchema>,
  ) {
    const g = await prisma.accessGrant.findFirst({ where: { id, userId: user.id } });
    if (!g) throw new NotFoundException('Credencial não encontrada');
    const hasScope = body.installations !== undefined || body.installationIds !== undefined;
    const scopes = hasScope ? await normalizeGrantScopes(user.id, body) : undefined;
    const updateData: Prisma.AccessGrantUpdateInput = {};
    if (body.skillIds !== undefined) {
      const skillIds = await normalizeSkillIds(user.id, body.skillIds);
      updateData.skills = { deleteMany: {}, create: skillIds.map((skillId) => ({ skillId })) };
    }
    if (body.name !== undefined) updateData.name = body.name;
    if (body.allowAdminTools !== undefined) {
      updateData.allowAdminTools = user.role === 'admin' && Boolean(body.allowAdminTools);
    }
    if (body.expiresAt !== undefined) {
      updateData.expiresAt = body.expiresAt ? new Date(body.expiresAt) : null;
    } else if (body.expiresInDays !== undefined) {
      updateData.expiresAt = body.expiresInDays ? new Date(Date.now() + body.expiresInDays * 86400_000) : null;
    }
    const [updated, endpoints] = await Promise.all([
      prisma.$transaction(async (tx) => {
        if (scopes) {
          await tx.accessGrantInstallation.deleteMany({ where: { grantId: id } });
          if (scopes.length) {
            await tx.accessGrantInstallation.createMany({
              data: scopes.map((s) => ({
                grantId: id,
                installationId: s.installationId,
                allowedTools: s.allowedTools == null ? Prisma.DbNull : s.allowedTools,
                allowedEndpoints: s.allowedEndpoints == null ? Prisma.DbNull : s.allowedEndpoints,
              })),
            });
          }
        }
        return tx.accessGrant.update({ where: { id }, data: updateData, include: grantInclude });
      }),
      this.userEndpoints(user.id),
    ]);
    return publicGrant(updated, endpoints);
  }

  @Delete(':id')
  @HttpCode(204)
  async revoke(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    const r = await prisma.accessGrant.updateMany({ where: { id, userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!r.count) throw new NotFoundException('Credencial não encontrada');
  }
}
