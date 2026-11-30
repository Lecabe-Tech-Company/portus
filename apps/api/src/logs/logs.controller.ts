import { Controller, Get, Query } from '@nestjs/common';
import { estimateTokens, prisma, type CallStatus, type Prisma, type User } from '@plugway/core';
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

  /** RN-14: total da conta, independente da retenção de logs e sem filtro de período. */
  @Get('stats/tokens/total')
  async tokenTotal(@CurrentUser() user: User) {
    const total = await prisma.accountTokenTotal.findUnique({ where: { userId: user.id } });
    const input = total?.inputTokens ?? BigInt(0);
    const output = total?.outputTokens ?? BigInt(0);
    return {
      inputTokens: input.toString(),
      outputTokens: output.toString(),
      totalTokens: (input + output).toString(),
    };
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

  /**
   * Painel de tokens: o que transita entre agente e MCPs (entrada = o que o agente envia,
   * saída = o que recebe). Geral, por dia, por MCP e por tool. Registros antigos sem contagem
   * entram estimados por tamanho (bytes/4) e são sinalizados em estimatedShare.
   */
  @Get('stats/tokens')
  async tokens(@CurrentUser() user: User, @Query('days') daysRaw?: string, @Query('mcp') mcpFilter?: string) {
    const days = Math.min(Math.max(Number(daysRaw) || 7, 1), 30);
    const since = new Date(Date.now() - days * 86400_000);
    const rows = await prisma.callLog.findMany({
      where: { userId: user.id, createdAt: { gte: since }, ...(mcpFilter ? { mcp: mcpFilter } : {}) },
      select: {
        mcp: true, tool: true, status: true, durationMs: true, createdAt: true, discovery: true,
        requestBytes: true, responseBytes: true, inputTokens: true, outputTokens: true,
      },
      take: 100_000,
    });

    type Agg = { calls: number; errors: number; inTokens: number; outTokens: number; maxOut: number; totalMs: number; outs: number[] };
    const agg = (): Agg => ({ calls: 0, errors: 0, inTokens: 0, outTokens: 0, maxOut: 0, totalMs: 0, outs: [] });
    const add = (a: Agg, inT: number, outT: number, ms: number, err: boolean) => {
      a.calls++;
      a.inTokens += inT;
      a.outTokens += outT;
      a.maxOut = Math.max(a.maxOut, outT);
      a.totalMs += ms;
      a.outs.push(outT);
      if (err) a.errors++;
    };
    const view = (a: Agg) => {
      const outs = [...a.outs].sort((x, y) => x - y);
      return {
        calls: a.calls,
        errors: a.errors,
        inTokens: a.inTokens,
        outTokens: a.outTokens,
        totalTokens: a.inTokens + a.outTokens,
        avgIn: a.calls ? Math.round(a.inTokens / a.calls) : 0,
        avgOut: a.calls ? Math.round(a.outTokens / a.calls) : 0,
        avgTotal: a.calls ? Math.round((a.inTokens + a.outTokens) / a.calls) : 0,
        p95Out: percentile(outs, 95),
        maxOut: a.maxOut,
        avgMs: a.calls ? Math.round(a.totalMs / a.calls) : 0,
      };
    };

    const total = agg();
    const discovery = agg();
    const execution = agg();
    const byMcp = new Map<string, Agg>();
    const byTool = new Map<string, { mcp: string; tool: string; discovery: boolean; a: Agg }>();
    const byDay = new Map<string, { day: string; calls: number; inTokens: number; outTokens: number }>();
    for (let i = days - 1; i >= 0; i--) {
      const day = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10);
      byDay.set(day, { day, calls: 0, inTokens: 0, outTokens: 0 });
    }
    let estimated = 0;
    for (const r of rows) {
      if (r.inputTokens == null || r.outputTokens == null) estimated++;
      const inT = r.inputTokens ?? estimateTokens(r.requestBytes);
      const outT = r.outputTokens ?? estimateTokens(r.responseBytes);
      const err = r.status !== 'ok';
      add(total, inT, outT, r.durationMs, err);
      add(r.discovery ? discovery : execution, inT, outT, r.durationMs, err);
      const m = byMcp.get(r.mcp) ?? agg();
      add(m, inT, outT, r.durationMs, err);
      byMcp.set(r.mcp, m);
      const key = `${r.discovery ? 'd' : 'x'}|${r.mcp}|${r.tool}`;
      const t = byTool.get(key) ?? { mcp: r.mcp, tool: r.tool, discovery: r.discovery, a: agg() };
      add(t.a, inT, outT, r.durationMs, err);
      byTool.set(key, t);
      const d = byDay.get(r.createdAt.toISOString().slice(0, 10));
      if (d) {
        d.calls++;
        d.inTokens += inT;
        d.outTokens += outT;
      }
    }
    const mcps = await prisma.callLog.findMany({
      where: { userId: user.id, createdAt: { gte: since } },
      distinct: ['mcp'],
      select: { mcp: true },
    });
    return {
      days,
      mcp: mcpFilter ?? null,
      totals: { ...view(total), estimatedShare: rows.length ? estimated / rows.length : 0 },
      discovery: view(discovery),
      execution: view(execution),
      byDay: [...byDay.values()],
      byMcp: [...byMcp.entries()].map(([mcp, a]) => ({ mcp, ...view(a) })).sort((x, y) => y.totalTokens - x.totalTokens),
      byTool: [...byTool.values()]
        .map(({ mcp, tool, discovery: d, a }) => ({ mcp, tool, discovery: d, ...view(a) }))
        .sort((x, y) => y.totalTokens - x.totalTokens)
        .slice(0, 200),
      mcps: mcps.map((m) => m.mcp).sort(),
    };
  }
}
