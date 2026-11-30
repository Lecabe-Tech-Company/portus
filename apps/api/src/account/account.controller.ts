import { Body, Controller, Delete, Get, HttpCode, Patch, Res, UnauthorizedException } from '@nestjs/common';
import type { Response } from 'express';
import * as argon2 from 'argon2';
import { z } from 'zod';
import { decryptEndpointHeaders, maskEndpointHeaders, adminMappings, listStoredValues, parseUrlParams, prisma, stopStdio, remotePool, type User } from '@plugway/core';
import { CurrentUser, clearSessionCookie } from '../common/session';
import { ZodPipe } from '../common/zod';
import { publicUser } from '../auth/auth.service';

const profileSchema = z.object({ name: z.string().trim().min(2).max(120) });
const deleteSchema = z.object({ password: z.string().min(1), confirm: z.literal('EXCLUIR') });

@Controller('account')
export class AccountController {
  @Patch()
  async profile(@CurrentUser() user: User, @Body(new ZodPipe(profileSchema)) body: z.infer<typeof profileSchema>) {
    return publicUser(await prisma.user.update({ where: { id: user.id }, data: { name: body.name } }));
  }

  @Get('sessions')
  sessions(@CurrentUser() user: User) {
    return prisma.session.findMany({
      where: { userId: user.id, mfaPassed: true, expiresAt: { gt: new Date() } },
      select: { id: true, ip: true, userAgent: true, createdAt: true, lastSeenAt: true },
      orderBy: { lastSeenAt: 'desc' },
    });
  }

  /** LGPD: exporta os dados da conta. Segredos (config, tokens) nunca saem. */
  @Get('export')
  async export(@CurrentUser() user: User, @Res({ passthrough: true }) res: Response) {
    const [installations, grants, templates, logs, restServices, restEndpoints, tokenTotal, storedValues] = await Promise.all([
      prisma.installation.findMany({
        where: { userId: user.id },
        select: { id: true, slug: true, name: true, transport: true, url: true, upstreamAuth: true, status: true, templateId: true, createdAt: true },
      }),
      prisma.accessGrant.findMany({
        where: { userId: user.id },
        select: {
          id: true, type: true, name: true, tokenPrefix: true, lastUsedAt: true, expiresAt: true, revokedAt: true, createdAt: true,
          installations: { select: { installationId: true, allowedTools: true, allowedEndpoints: true } },
        },
      }),
      prisma.template.findMany({ where: { authorId: user.id } }),
      prisma.callLog.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' } }),
      prisma.restService.findMany({ where: { userId: user.id }, orderBy: { slug: 'asc' } }),
      prisma.restEndpoint.findMany({ where: { userId: user.id }, orderBy: { slug: 'asc' } }),
      prisma.accountTokenTotal.findUnique({ where: { userId: user.id } }),
      listStoredValues(user.id),
    ]);
    res.setHeader('Content-Disposition', `attachment; filename="plugway-export-${new Date().toISOString().slice(0, 10)}.json"`);
    return {
      exportedAt: new Date(),
      user: publicUser(user),
      installations,
      restServices,
      restEndpoints: restEndpoints.map((ep) => ({
        id: ep.id,
        serviceId: ep.serviceId,
        slug: ep.slug,
        name: ep.name,
        description: ep.description,
        method: ep.method,
        url: ep.url,
        urlParams: adminMappings(parseUrlParams(ep.urlParams)),
        headers: maskEndpointHeaders(decryptEndpointHeaders(ep.headers)),
        inputSchema: ep.inputSchema,
        outputSchema: ep.outputSchema,
        timeoutMs: ep.timeoutMs,
        responsePolicy: ep.responsePolicy,
        enabled: ep.enabled,
        createdAt: ep.createdAt,
      })),
      storedValues,
      grants,
      templates: templates.map(({ oauthClientSecret, ...t }) => t),
      callLogs: logs,
      accountTokenTotal: {
        inputTokens: (tokenTotal?.inputTokens ?? BigInt(0)).toString(),
        outputTokens: (tokenTotal?.outputTokens ?? BigInt(0)).toString(),
        totalTokens: ((tokenTotal?.inputTokens ?? BigInt(0)) + (tokenTotal?.outputTokens ?? BigInt(0))).toString(),
      },
    };
  }

  /** LGPD: exclusão definitiva. Templates públicos ficam sem autor (onDelete SetNull). */
  @Delete()
  @HttpCode(200)
  async remove(
    @CurrentUser() user: User,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodPipe(deleteSchema)) body: z.infer<typeof deleteSchema>,
  ) {
    if (!(await argon2.verify(user.passwordHash, body.password))) throw new UnauthorizedException('Senha incorreta');
    const insts = await prisma.installation.findMany({ where: { userId: user.id }, select: { id: true, transport: true } });
    await Promise.all(
      insts.map((i) => (i.transport === 'stdio' ? stopStdio(i.id) : i.transport === 'builtin' ? Promise.resolve() : remotePool.drop(i.id))),
    );
    // Templates privados do usuário somem; instalações (de qualquer um) que dependam deles também.
    await prisma.$transaction([
      prisma.installation.deleteMany({ where: { userId: user.id } }),
      prisma.installation.deleteMany({ where: { template: { authorId: user.id, visibility: 'private' } } }),
      prisma.template.deleteMany({ where: { authorId: user.id, visibility: 'private', installations: { none: {} } } }),
      prisma.callLog.deleteMany({ where: { userId: user.id } }),
      prisma.user.delete({ where: { id: user.id } }),
    ]);
    clearSessionCookie(res);
    return { ok: true };
  }
}
