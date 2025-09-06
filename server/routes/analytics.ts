import type { Express, Request, Response } from "express";
import { db } from "../db/drizzle";
import { orderEvents, tradingPairs } from "../db/schema";
import { sql, desc, eq, and, gte } from "drizzle-orm";

export function registerAnalyticsRoutes(app: Express) {
  // Timeseries of PnL and Fees
  app.get('/api/analytics/timeseries', async (req: Request, res: Response) => {
    try {
      const bucket = (req.query.bucket as string) || 'hour'; // 'hour' | 'day'
      const since = req.query.since ? new Date(String(req.query.since)) : undefined;

      const truncate = bucket === 'day' ? sql`date_trunc('day', ${orderEvents.ts})` : sql`date_trunc('hour', ${orderEvents.ts})`;

      const rows = await db
        .select({
          ts: truncate,
          pnl: sql<string>`COALESCE(SUM(${orderEvents.pnlAfterFees}), '0')`,
          fees: sql<string>`COALESCE(SUM(CASE WHEN ${orderEvents.feeBps} IS NOT NULL THEN (${orderEvents.price} * ${orderEvents.size} * ${orderEvents.feeBps} / 10000) ELSE 0 END), '0')`,
          trades: sql<string>`COUNT(*)`,
        })
        .from(orderEvents)
        .where(since ? gte(orderEvents.ts, since) : undefined as any)
        .groupBy(truncate)
        .orderBy(desc(truncate));

      res.json(rows.map(r => ({
        ts: (r as any).ts,
        pnl: Number((r as any).pnl || 0),
        fees: Number((r as any).fees || 0),
        trades: Number((r as any).trades || 0),
      })).reverse());
    } catch (e) {
      res.status(500).json({ message: 'Internal server error' });
    }
  });

  // Aggregation by Pair
  app.get('/api/analytics/by-pair', async (_req: Request, res: Response) => {
    try {
      const rows = await db
        .select({
          pairId: tradingPairs.id,
          symbol: tradingPairs.symbol,
          trades: sql<string>`COUNT(${orderEvents.id})`,
          pnl: sql<string>`COALESCE(SUM(${orderEvents.pnlAfterFees}), '0')`,
          fees: sql<string>`COALESCE(SUM(CASE WHEN ${orderEvents.feeBps} IS NOT NULL THEN (${orderEvents.price} * ${orderEvents.size} * ${orderEvents.feeBps} / 10000) ELSE 0 END), '0')`,
        })
        .from(orderEvents)
        .leftJoin(tradingPairs, eq(tradingPairs.id, orderEvents.pairId))
        .groupBy(tradingPairs.id, tradingPairs.symbol)
        .orderBy(desc(sql`SUM(${orderEvents.pnlAfterFees})`));

      res.json(rows.map(r => ({
        pair: r.symbol || `Pair ${r.pairId}`,
        trades: Number((r as any).trades || 0),
        pnl: Number((r as any).pnl || 0),
        fees: Number((r as any).fees || 0),
      })));
    } catch (e) {
      res.status(500).json({ message: 'Internal server error' });
    }
  });
}


