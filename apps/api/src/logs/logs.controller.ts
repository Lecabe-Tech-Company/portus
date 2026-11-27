import { Controller, Get, Query } from '@nestjs/common';
import { prisma, type CallStatus, type Prisma, type User } from '@plugway/core';
import { CurrentUser } from '../common/session';

const STATUSES: CallStatus[] = ['ok', 'tool_error', 'timeout', 'denied', 'upstream_error'];

function percentile(sorted: number[], p: number) {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

@Controller()
export class LogsController {
  /** CU-13: lista paginada por cursor (createdAt). */
  @Get('logs')
  async logs(
    @CurrentUser() user: User,
    @Query('grantId') grantId?: string,
    @Query('installationId') installationId?: string,
    @Query('status') status?: string,
    @Query('before') before?: string,
    @Query('limit') limitRaw?: string,
  ) {
    const limit = Math.min(Math.max(Number(limitRaw) || 50, 1), 200);
    const where: Prisma.CallLogWhereInput = { userId: user.id };
    if (grantId) where.grantId = grantId;
    if (installationId) where.installationId = installationId;
    if (status && STATUSES.includes(status as CallStatus)) where.status = status as CallStatus;
    if (before && !Number.isNaN(Date.parse(before))) where.createdAt = { lt: new Date(before) };
    const rows = await prisma.callLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
      include: { grant: { select: { id: true, name: true } } },
    });
    const items = rows.slice(0, limit).map(({ grant, ...r }) => ({ ...r, grantName: grant?.name ?? null }));
    return { items, nextBefore: rows.length > limit ? items[items.length - 1].createdAt : null };
  }

  /** Painel de uso: volume, erros, latência, tools e MCPs mais usados. */
  @Get('stats/usage')
  async usage(@CurrentUser() user: User, @Query('days') daysRaw?: string) {
    const days = Math.min(Math.max(Number(daysRaw) || 7, 1), 30);
    const since = new Date(Date.now() - days * 86400_000);
    const rows = await prisma.callLog.findMany({
      where: { userId: user.id, createdAt: { gte: since } },
      select: { mcp: true, tool: true, status: true, durationMs: true, createdAt: true },
      take: 100_000,
    });
    const byDay = new Map<string, { day: string; calls: number; errors: number }>();
    for (let i = days - 1; i >= 0; i--) {
      const day = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10);
      byDay.set(day, { day, calls: 0, errors: 0 });
    }
    const tools = new Map<string, { mcp: string; tool: string; calls: number; errors: number }>();
    const mcps = new Map<string, { mcp: string; calls: number; errors: number; totalMs: number }>();
    const durations: number[] = [];
    let errors = 0;
    for (const r of rows) {
      const err = r.status !== 'ok';
      if (err) errors++;
      durations.push(r.durationMs);
      const d = byDay.get(r.createdAt.toISOString().slice(0, 10));
      if (d) {
        d.calls++;
        if (err) d.errors++;
      }
      const key = `${r.mcp}/${r.tool}`;
      const t = tools.get(key) ?? { mcp: r.mcp, tool: r.tool, calls: 0, errors: 0 };
      t.calls++;
      if (err) t.errors++;
      tools.set(key, t);
      const m = mcps.get(r.mcp) ?? { mcp: r.mcp, calls: 0, errors: 0, totalMs: 0 };
      m.calls++;
      m.totalMs += r.durationMs;
      if (err) m.errors++;
      mcps.set(r.mcp, m);
    }
    durations.sort((a, b) => a - b);
    const [installations, grants] = await Promise.all([
      prisma.installation.groupBy({ by: ['status'], where: { userId: user.id }, _count: true }),
      prisma.accessGrant.count({ where: { userId: user.id, revokedAt: null } }),
    ]);
    return {
      days,
      totals: {
        calls: rows.length,
        errors,
        errorRate: rows.length ? errors / rows.length : 0,
        p50Ms: percentile(durations, 50),
        p95Ms: percentile(durations, 95),
      },
      byDay: [...byDay.values()],
      topTools: [...tools.values()].sort((a, b) => b.calls - a.calls).slice(0, 10),
      byMcp: [...mcps.values()]
        .sort((a, b) => b.calls - a.calls)
        .map(({ totalMs, ...m }) => ({ ...m, avgMs: Math.round(totalMs / m.calls) })),
      installations: Object.fromEntries(installations.map((g) => [g.status, g._count])),
      activeGrants: grants,
    };
  }
}
