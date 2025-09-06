import type { Express, Request, Response } from "express";
import { cfg, env } from "../core/config";
import { getAdapterHealth, getQueueStats, metrics as defMetrics } from "../trading/adapters/definitive/http";
import { getPortfolioBalances } from "../trading/adapters/definitive/trading";
import { botState } from "../core/state";
import { botState } from "../core/state";

export function registerHealthRoutes(app: Express) {
  app.get("/api/health", async (_req: Request, res: Response) => {
    const adapter = {
      venue: 'definitive',
      apiBase: cfg.definitive.apiBase,
      enabled: env.DATASOURCE === 'REAL',
      health: getAdapterHealth(),
      queue: getQueueStats(),
      metrics: {
        quotesRequested: defMetrics.dispatches,
        quotesServed: defMetrics.served,
        quotesCached: defMetrics.cached,
        avgWaitMs: defMetrics.dispatches ? Math.round(defMetrics.totalWaitMs / Math.max(1, defMetrics.dispatches)) : 0,
      },
      portfolio: undefined as any,
    };
    if (env.DATASOURCE === 'REAL') {
      try {
        const pf = await getPortfolioBalances();
        adapter.portfolio = pf;
        try {
          if (typeof pf?.totalUsd === 'number') {
            botState.venueCache.totalUsd = pf.totalUsd;
            botState.venueCache.ts = Date.now();
          }
        } catch {}
      } catch {}
    }
    res.json({ status: 'ok', timestamp: Date.now(), environment: env.NODE_ENV, datasource: env.DATASOURCE, risk: botState.risk, adapter });
  });
}


