import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { env, prisma, refreshToolCache, scheduledToolRefreshWhere } from '@plugway/core';
import { Queue, Worker } from 'bullmq';
import { RedisService } from './common/redis.service';

const QUEUE_NAME = 'installation-tool-refresh';
const CONCURRENCY = 8;
const BATCH_SIZE = 200;
const SWEEP_INTERVAL_MS = 5 * 60_000;

type RefreshJob = { installationId: string };

@Injectable()
export class ToolRefreshService implements OnModuleDestroy {
  private readonly log = new Logger(ToolRefreshService.name);
  private readonly queue: Queue<RefreshJob>;
  private readonly worker: Worker<RefreshJob>;

  constructor(private readonly redis: RedisService) {
    this.queue = new Queue<RefreshJob>(QUEUE_NAME, {
      connection: redis.client,
      defaultJobOptions: {
        attempts: 2,
        backoff: { type: 'fixed', delay: 5_000 },
        removeOnComplete: true,
        removeOnFail: { count: 100 },
      },
    });
    this.queue.on('error', (err) => this.log.error(`Fila de atualização: ${err.message}`));
    this.worker = new Worker<RefreshJob>(
      QUEUE_NAME,
      async ({ data }) => { await refreshToolCache(data.installationId, { scheduled: true }); },
      { connection: { url: env.redisUrl }, concurrency: CONCURRENCY },
    );
    this.worker.on('error', (err) => this.log.error(`Worker de atualização: ${err.message}`));
    this.worker.on('failed', (job, err) => this.log.warn(`Atualização de ${job?.data.installationId}: ${err.message}`));
  }

  @Cron(CronExpression.EVERY_5_MINUTES, { waitForCompletion: true })
  async enqueueRefreshes() {
    const startedAt = new Date();
    const window = Math.floor(startedAt.getTime() / SWEEP_INTERVAL_MS);
    const locked = await this.redis.client.set(`lock:tool-refresh:${window}`, '1', 'PX', 2 * SWEEP_INTERVAL_MS, 'NX');
    if (locked !== 'OK') return;

    await this.queue.setGlobalConcurrency(CONCURRENCY);
    let afterId: string | undefined;
    while (true) {
      const rows = await prisma.installation.findMany({
        where: {
          ...scheduledToolRefreshWhere(startedAt),
          createdAt: { lte: startedAt },
          ...(afterId ? { id: { gt: afterId } } : {}),
        },
        select: { id: true },
        orderBy: { id: 'asc' },
        take: BATCH_SIZE,
      });
      if (!rows.length) return;
      await this.queue.addBulk(rows.map(({ id }) => ({
        name: 'refresh-tools',
        data: { installationId: id },
        opts: { deduplication: { id } },
      })));
      if (rows.length < BATCH_SIZE) return;
      afterId = rows[rows.length - 1].id;
    }
  }

  async onModuleDestroy() {
    await this.worker.close();
    await this.queue.close();
  }
}
