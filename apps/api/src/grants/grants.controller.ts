import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { newAccessToken, Prisma, prisma, type GrantInstallationScope, type User } from '@plugway/core';
import { CurrentUser } from '../common/session';
import { ZodPipe } from '../common/zod';

export const grantScopeItemSchema = z.object({
  installationId: z.string().uuid(),
  /** null = todas as tools; array = apenas as tools especificadas. */
  allowedTools: z.array(z.string().trim().min(1).max(200)).max(2000).nullable().optional(),
});

const createSchema = z.object({
  name: z.string().trim().min(1, 'Informe um nome').max(80),
  installationIds: z.array(z.string().uuid()).max(500).optional(),
  installations: z.array(grantScopeItemSchema).max(500).optional(),
  expiresInDays: z.number().int().min(1).max(3650).nullable().default(null),
});
const updateSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  installationIds: z.array(z.string().uuid()).max(500).optional(),
  installations: z.array(grantScopeItemSchema).max(500).optional(),
});

export const grantInclude = {
  installations: {
    include: {
      installation: {
        select: {
          id: true,
          slug: true,
          name: true,
          status: true,
          toolCache: { select: { tools: true } },
        },
      },
    },
  },
  oauthClient: { select: { clientId: true, metadata: true } },
} satisfies Prisma.AccessGrantInclude;

export function publicGrant(g: Prisma.AccessGrantGetPayload<{ include: typeof grantInclude }>) {
  const meta = g.oauthClient?.metadata as { client_name?: string; client_uri?: string } | undefined;
  return {
    id: g.id,
    type: g.type,
    name: g.name,
    tokenPrefix: g.tokenPrefix,
    clientName: meta?.client_name ?? null,
    lastUsedAt: g.lastUsedAt,
    expiresAt: g.expiresAt,
    revokedAt: g.revokedAt,
    createdAt: g.createdAt,
    installations: g.installations.map((row) => {
      const cached = (row.installation.toolCache?.tools as { name: string }[] | undefined) ?? [];
      const allowedTools = Array.isArray(row.allowedTools)
        ? (row.allowedTools as unknown[]).filter((t): t is string => typeof t === 'string')
        : null;
      return {
        id: row.installation.id,
        slug: row.installation.slug,
        name: row.installation.name,
        status: row.installation.status,
        toolCount: cached.length,
        allowedTools,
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

export async function normalizeGrantScopes(
  userId: string,
  input: { installations?: z.infer<typeof grantScopeItemSchema>[]; installationIds?: string[] },
): Promise<GrantInstallationScope[]> {
  const raw: GrantInstallationScope[] = input.installations
    ? input.installations.map((s) => ({
        installationId: s.installationId,
        allowedTools: s.allowedTools == null ? null : [...new Set(s.allowedTools)],
      }))
    : (input.installationIds ?? []).map((installationId) => ({ installationId, allowedTools: null }));

  const byId = new Map<string, GrantInstallationScope>();
  for (const s of raw) byId.set(s.installationId, s);
  const uniqueIds = [...byId.keys()];
  if (uniqueIds.length) await assertOwnInstallations(userId, uniqueIds);
  return [...byId.values()];
}

@Controller('grants')
export class GrantsController {
  @Get()
  async list(@CurrentUser() user: User) {
    const rows = await prisma.accessGrant.findMany({ where: { userId: user.id }, include: grantInclude, orderBy: { createdAt: 'desc' } });
    return rows.map(publicGrant);
  }

  /** CU-10: o token aparece uma única vez nesta resposta. */
  @Post()
  async create(@CurrentUser() user: User, @Body(new ZodPipe(createSchema)) body: z.infer<typeof createSchema>) {
    const scopes = await normalizeGrantScopes(user.id, body);
    const { token, hash, display } = newAccessToken('token');
    const g = await prisma.accessGrant.create({
      data: {
        userId: user.id,
        type: 'token',
        name: body.name,
        tokenPrefix: display,
        tokenHash: hash,
        expiresAt: body.expiresInDays ? new Date(Date.now() + body.expiresInDays * 86400_000) : null,
        installations: {
          create: scopes.map((s) => ({
            installationId: s.installationId,
            allowedTools: s.allowedTools == null ? Prisma.DbNull : s.allowedTools,
          })),
        },
      },
      include: grantInclude,
    });
    return { grant: publicGrant(g), token };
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
    const updated = await prisma.$transaction(async (tx) => {
      if (scopes) {
        await tx.accessGrantInstallation.deleteMany({ where: { grantId: id } });
        if (scopes.length) {
          await tx.accessGrantInstallation.createMany({
            data: scopes.map((s) => ({
              grantId: id,
              installationId: s.installationId,
              allowedTools: s.allowedTools == null ? Prisma.DbNull : s.allowedTools,
            })),
          });
        }
      }
      return tx.accessGrant.update({ where: { id }, data: { name: body.name }, include: grantInclude });
    });
    return publicGrant(updated);
  }

  @Delete(':id')
  @HttpCode(204)
  async revoke(@CurrentUser() user: User, @Param('id', ParseUUIDPipe) id: string) {
    const r = await prisma.accessGrant.updateMany({ where: { id, userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!r.count) throw new NotFoundException('Credencial não encontrada');
  }
}
