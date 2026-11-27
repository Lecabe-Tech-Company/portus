import { Controller, Get, HttpCode, Res } from '@nestjs/common';
import type { Response } from 'express';
import { healthReport } from '@portus/shared';
import { PrismaService } from './prisma.service';
import { RedisService } from './redis.service';

async function check(fn: () => Promise<unknown>) {
  try {
    await fn();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  @Get()
  @HttpCode(200)
  async health(@Res({ passthrough: true }) res: Response) {
    const report = healthReport('api', {
      postgres: await check(() => this.prisma.$queryRaw`SELECT 1`),
      redis: await check(async () => {
        if (this.redis.client.status === 'wait') await this.redis.client.connect();
        return this.redis.client.ping();
      }),
    });
    if (report.status !== 'ok') res.status(503);
    return report;
  }
}
