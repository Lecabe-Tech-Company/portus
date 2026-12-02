import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { env, prisma, refreshExpiringOAuthTokens, refreshToolCache } from '@plugway/core';
import { MailerService } from './common/mailer.service';
import { RedisService } from './common/redis.service';

/** Códigos de transição para needs_auth que indicam queda real (não ação do usuário). RN-OC-032. */
const NOTIFY_CODES = ['NEEDS_AUTH', 'OAUTH_ERROR', 'OAUTH_ISSUER_MISMATCH'];
const escapeHtml = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const LOG_RETENTION_DAYS = 30;

/** Jobs periódicos (SPEC §10). Um lock no Redis evita execução dupla se houver mais de uma réplica. */
@Injectable()
export class JobsService {
  private readonly log = new Logger('Jobs');

  constructor(
    private readonly redis: RedisService,
    private readonly mailer: MailerService,
  ) {}

  private async locked(name: string, ttlSec: number, fn: () => Promise<void>) {
    const ok = await this.redis.client.set(`lock:${name}`, '1', 'EX', ttlSec, 'NX');
    if (ok !== 'OK') return;
    try {
      await fn();
    } catch (err) {
      this.log.error(`${name}: ${err}`);
    }
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM)
  purgeLogs() {
    return this.locked('purge-logs', 3600, async () => {
      const cutoff = new Date(Date.now() - LOG_RETENTION_DAYS * 86400_000);
      const r = await prisma.callLog.deleteMany({ where: { createdAt: { lt: cutoff } } });
      await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
      await prisma.authToken.deleteMany({ where: { expiresAt: { lt: new Date() } } });
      await prisma.installationStatusEvent.deleteMany({ where: { createdAt: { lt: cutoff } } });
      this.log.log(`logs removidos: ${r.count}`);
    });
  }

  /** Atualiza o cache de tools a cada 24h (o hub também atualiza ao receber list_changed). */
  @Cron(CronExpression.EVERY_HOUR)
  refreshStaleCaches() {
    return this.locked('refresh-caches', 3000, async () => {
      const stale = await prisma.installation.findMany({
        where: {
          status: { in: ['ok', 'error', 'pending'] },
          user: { suspendedAt: null },
          OR: [{ toolCache: null }, { toolCache: { refreshedAt: { lt: new Date(Date.now() - 86400_000) } } }],
        },
        select: { id: true },
        take: 200,
      });
      for (const i of stale) await refreshToolCache(i.id).catch((err) => this.log.warn(`refresh ${i.id}: ${err}`));
    });
  }

  /** RN-OC-033: renova tokens OAuth que expiram nos próximos 10 min. */
  @Cron(CronExpression.EVERY_5_MINUTES)
  refreshOAuthTokens() {
    return this.locked('refresh-oauth', 240, async () => {
      await refreshExpiringOAuthTokens(100, (msg) => this.log.log(msg));
    });
  }

  /** RN-OC-032: avisa o dono quando um conector OAuth cai para needs_auth (no máximo 1 e-mail por instalação a cada 24 h). */
  @Cron(CronExpression.EVERY_10_MINUTES)
  notifyDisconnected() {
    return this.locked('notify-disconnected', 540, async () => {
      const dayAgo = new Date(Date.now() - 86400_000);
      const pending = await prisma.installationStatusEvent.findMany({
        where: { toStatus: 'needs_auth', notifiedAt: null, createdAt: { gt: dayAgo } },
        select: { id: true, installationId: true, code: true },
        take: 500,
      });
      const byInstallation = new Map<string, { ids: bigint[]; notify: boolean }>();
      for (const e of pending) {
        const entry = byInstallation.get(e.installationId) ?? { ids: [], notify: false };
        entry.ids.push(e.id);
        entry.notify ||= NOTIFY_CODES.includes(e.code ?? '');
        byInstallation.set(e.installationId, entry);
      }
      for (const [installationId, { ids, notify }] of byInstallation) {
        const inst = await prisma.installation.findUnique({
          where: { id: installationId },
          select: { name: true, status: true, user: { select: { email: true, suspendedAt: true } } },
        });
        const recent = await prisma.installationStatusEvent.count({ where: { installationId, notifiedAt: { gt: dayAgo } } });
        const send = notify && inst?.status === 'needs_auth' && !inst.user.suspendedAt && !recent;
        if (send) {
          const url = `${env.appUrl}/installations/${installationId}`;
          await this.mailer.sendAction(
            inst!.user.email,
            `Plugway: o conector ${inst!.name} precisa ser reconectado`,
            `O conector "${escapeHtml(inst!.name)}" perdeu a autorização com o provedor e parou de responder aos seus agentes. Reconecte para voltar a usar.`,
            'Reconectar conector',
            url,
          );
        }
        // Tratado: data real só quando houve e-mail (conta na janela de 24 h); época zero quando não houve.
        await prisma.installationStatusEvent.updateMany({ where: { id: { in: ids } }, data: { notifiedAt: send ? new Date() : new Date(0) } });
      }
    });
  }
}
