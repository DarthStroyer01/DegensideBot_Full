import type { Express, Request, Response } from "express";
import { db } from "../db/drizzle";
import { tradingPairs } from "../db/schema";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { cfg } from "../core/config";
import { botState } from "../core/state";

export function registerPairRoutes(app: Express) {
  app.get("/api/pairs", async (req: Request, res: Response) => {
    const minVolume = req.query.minVolume ? Number(req.query.minVolume) : undefined;
    const maxSpread = req.query.maxSpread ? Number(req.query.maxSpread) : undefined;
    const chain = req.query.chain as string | undefined;

    const rows = await db.select().from(tradingPairs).orderBy(desc(tradingPairs.lastSeenTs));
    let result = rows;
    if (minVolume !== undefined) result = result.filter(r => Number(r.vol24hUsd) >= minVolume);
    if (maxSpread !== undefined) result = result.filter(r => (r.spreadBps ?? 0) <= maxSpread);
    if (chain) result = result.filter(r => r.chain === chain);

    const mapped = result.map(r => {
      // Get real-time price from bot state if available
      const realTimePrice = botState.pairs.get(r.symbol)?.price;
      const price = realTimePrice || Math.max(0.0001, Number(r.liquidityUsd) / 100000);
      
      return {
        pairId: r.symbol,
        chain: r.chain as any,
        price: price,
        spreadBps: r.spreadBps ?? 0,
        atrPct: r.atrPct ?? 0,
        vol24hUsd: Number(r.vol24hUsd ?? 0),
        depth2pctUsd: Number(r.depth2pctUsd ?? 0),
        tokenAgeDays: r.tokenAgeDays ?? 0,
        projectedNetEdgeBps: Math.max(0, (r.spreadBps ?? 0) - (r.chain === 'ETH' ? 15 : 8)),
        makerFeeBps: r.chain === 'ETH' ? 5.0 : 2.5,
        takerFeeBps: r.chain === 'ETH' ? 15.0 : 7.5,
        estSlippageBps: r.chain === 'ETH' ? 20 : 8,
        mode: 'RANGE' as const,
        inventoryUsd: 0,
        inventoryCapUsd: 0,
        status: (r.status as any) ?? 'OK',
      };
    });

    res.json(mapped);
  });

  app.get("/api/pairs/:pairId", async (req: Request, res: Response) => {
    const id = req.params.pairId;
    const row = (await db.select().from(tradingPairs).where(eq(tradingPairs.symbol, id)).limit(1))[0];
    if (!row) return res.status(404).json({ message: "Pair not found" });

    const pair = {
      pairId: row.symbol,
      chain: row.chain as any,
      price: 0,
      spreadBps: row.spreadBps ?? 0,
      atrPct: row.atrPct ?? 0,
      vol24hUsd: Number(row.vol24hUsd ?? 0),
      depth2pctUsd: Number(row.depth2pctUsd ?? 0),
      tokenAgeDays: row.tokenAgeDays ?? 0,
      projectedNetEdgeBps: Math.max(0, (row.spreadBps ?? 0) - (row.chain === 'ETH' ? 15 : 8)),
      makerFeeBps: row.chain === 'ETH' ? 5.0 : 2.5,
      takerFeeBps: row.chain === 'ETH' ? 15.0 : 7.5,
      estSlippageBps: row.chain === 'ETH' ? 20 : 8,
      mode: 'RANGE' as const,
      inventoryUsd: 0,
      inventoryCapUsd: 0,
      status: (row.status as any) ?? 'OK',
    };
    res.json(pair);
  });
}


