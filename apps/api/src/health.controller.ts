import { Controller, Get, HttpCode, Res } from '@nestjs/common';
import type { Response } from 'express';
import { healthReport } from '@plugway/shared';
import { prisma } from '@plugway/core';
import { Public } from './common/session';
import { RedisService } from './common/redis.service';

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
  constructor(private readonly redis: RedisService) {}

  @Public()
  @Get()
  @HttpCode(200)
  async health(@Res({ passthrough: true }) res: Response) {
    const report = healthReport('api', {
      postgres: await check(() => prisma.$queryRaw`SELECT 1`),
      redis: await check(() => this.redis.client.ping()),
    });
    if (report.status !== 'ok') res.status(503);
    return report;
  }
}
