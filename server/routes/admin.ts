import type { Express, Request, Response } from "express";
import { db } from "../db/drizzle";
import { botStates, orderEvents, tradingPairs } from "../db/schema";
import { botState } from "../core/state";
import { sql } from "drizzle-orm";
import { getPortfolioBalances } from "../trading/adapters/definitive/trading";
import { request as defRequest } from "../trading/adapters/definitive/http";

export function registerAdminRoutes(app: Express) {
  // Pause all trading (in-memory switch)
  app.post('/api/admin/pause-all', async (req: Request, res: Response) => {
    try {
      const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
      if (!fromLocalhost) return res.status(403).json({ message: 'Forbidden - localhost only' });
      botState.kpis.modeCounts.PAUSE = (botState.kpis.activePairs || 0);
      process.env.BOT_PAUSED = 'true';
      res.json({ success: true, paused: true });
    } catch (e) {
      res.status(500).json({ message: 'Internal server error' });
    }
  });

  // Resume all trading
  app.post('/api/admin/resume-all', async (req: Request, res: Response) => {
    try {
      const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
      if (!fromLocalhost) return res.status(403).json({ message: 'Forbidden - localhost only' });
      process.env.BOT_PAUSED = 'false';
      res.json({ success: true, paused: false });
    } catch (e) {
      res.status(500).json({ message: 'Internal server error' });
    }
  });
  // Paper trading toggle
  app.post('/api/admin/toggle-paper', async (req: Request, res: Response) => {
    try {
      const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
      if (!fromLocalhost) {
        return res.status(403).json({ message: 'Forbidden - localhost only' });
      }

      const currentMode = process.env.ENABLE_LIVE_TRADING === 'true';
      const newMode = !currentMode;
      
      // Update environment variable (this will take effect on restart)
      process.env.ENABLE_LIVE_TRADING = newMode.toString();
      // When switching to LIVE, force paused=true until user explicitly resumes
      if (newMode) {
        process.env.BOT_PAUSED = 'true';
        // Auto-reset daily metrics when going LIVE
        const today = new Date();
        today.setHours(0,0,0,0);
        await db.delete(orderEvents).where(sql`date(${orderEvents.ts}) >= date(${today})`);
        botState.kpis.dailyPnlUsd = 0;
        botState.kpis.feesTodayUsd = 0;
      }
      
      // Update bot state
      await db.insert(botStates).values({
        bankrollUsd: botState.kpis.bankrollUsd,
        equityUsd: botState.kpis.bankrollUsd + botState.kpis.dailyPnlUsd,
        dailyPnlUsd: botState.kpis.dailyPnlUsd,
        feesTodayUsd: botState.kpis.feesTodayUsd,
        modeCountsJson: botState.kpis.modeCounts,
      });

      res.json({ 
        success: true,
        isPaperTrading: !newMode,
        paused: process.env.BOT_PAUSED === 'true',
        message: newMode ? 'Switched to LIVE trading (paused until you Resume All)' : 'Switched to PAPER trading'
      });
    } catch (error) {
      console.error('Error toggling paper trading:', error);
      res.status(500).json({ message: 'Internal server error' });
    }
  });

  // Set bankroll
  app.post('/api/admin/set-bankroll', async (req: Request, res: Response) => {
    try {
      const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
      if (!fromLocalhost) {
        return res.status(403).json({ message: 'Forbidden - localhost only' });
      }

      const { bankrollUsd } = req.body;
      if (typeof bankrollUsd !== 'number' || bankrollUsd <= 0) {
        return res.status(400).json({ message: 'Invalid bankroll amount' });
      }

      // Update bot state
      botState.kpis.bankrollUsd = bankrollUsd;
      
      await db.insert(botStates).values({
        bankrollUsd: bankrollUsd,
        equityUsd: bankrollUsd + botState.kpis.dailyPnlUsd,
        dailyPnlUsd: botState.kpis.dailyPnlUsd,
        feesTodayUsd: botState.kpis.feesTodayUsd,
        modeCountsJson: botState.kpis.modeCounts,
      });

      res.json({ 
        success: true,
        bankrollUsd: bankrollUsd,
        message: `Bankroll set to $${bankrollUsd.toFixed(2)}`
      });
    } catch (error) {
      console.error('Error setting bankroll:', error);
      res.status(500).json({ message: 'Internal server error' });
    }
  });

  // Reset daily stats
  app.post('/api/admin/reset-daily', async (req: Request, res: Response) => {
    try {
      const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
      if (!fromLocalhost) {
        return res.status(403).json({ message: 'Forbidden - localhost only' });
      }

      // Reset daily PnL and fees
      botState.kpis.dailyPnlUsd = 0;
      botState.kpis.feesTodayUsd = 0;
      
      await db.insert(botStates).values({
        bankrollUsd: botState.kpis.bankrollUsd,
        equityUsd: botState.kpis.bankrollUsd,
        dailyPnlUsd: 0,
        feesTodayUsd: 0,
        modeCountsJson: botState.kpis.modeCounts,
      });

      res.json({ 
        success: true,
        message: 'Daily stats reset successfully'
      });
    } catch (error) {
      console.error('Error resetting daily stats:', error);
      res.status(500).json({ message: 'Internal server error' });
    }
  });

  // Reset session (start a fresh session clock and clear realized PnL since start)
  app.post('/api/admin/reset-session', async (req: Request, res: Response) => {
    try {
      const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
      if (!fromLocalhost) {
        return res.status(403).json({ message: 'Forbidden - localhost only' });
      }

      // Reset in-memory session start
      botState.startTime = Date.now();

      // No DB deletes; session realized PnL is computed from events since start
      // Just record a bot state snapshot for audit
      await db.insert(botStates).values({
        bankrollUsd: botState.kpis.bankrollUsd,
        equityUsd: botState.kpis.bankrollUsd + botState.kpis.dailyPnlUsd,
        dailyPnlUsd: botState.kpis.dailyPnlUsd,
        feesTodayUsd: botState.kpis.feesTodayUsd,
        modeCountsJson: botState.kpis.modeCounts,
      });

      res.json({ success: true, sessionStartTime: new Date(botState.startTime).toISOString() });
    } catch (error) {
      console.error('Error resetting session:', error);
      res.status(500).json({ message: 'Internal server error' });
    }
  });

  // Complete reset (bankroll + daily stats)
  app.post('/api/admin/reset-all', async (req: Request, res: Response) => {
    try {
      const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
      if (!fromLocalhost) {
        return res.status(403).json({ message: 'Forbidden - localhost only' });
      }

      // Clear today's order events (this is what affects daily PnL)
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      await db.delete(orderEvents).where(sql`date(${orderEvents.ts}) >= date(${today})`);
      console.log('[admin] Cleared today\'s order events');

      // Reset everything to defaults
      botState.kpis.bankrollUsd = 1000;
      botState.kpis.dailyPnlUsd = 0;
      botState.kpis.feesTodayUsd = 0;
      botState.kpis.activePairs = 0;
      botState.kpis.modeCounts = { RANGE: 0, TREND: 0, PAUSE: 0 };
      
      await db.insert(botStates).values({
        bankrollUsd: 1000,
        equityUsd: 1000,
        dailyPnlUsd: 0,
        feesTodayUsd: 0,
        modeCountsJson: { RANGE: 0, TREND: 0, PAUSE: 0 },
      });

      res.json({ 
        success: true,
        message: 'Complete reset successful - bankroll: $1,000, all stats cleared'
      });
    } catch (error) {
      console.error('Error performing complete reset:', error);
      res.status(500).json({ message: 'Internal server error' });
    }
  });

  // Force discovery refresh
  app.post('/api/admin/refresh-discovery', async (req: Request, res: Response) => {
    try {
      const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
      if (!fromLocalhost) {
        return res.status(403).json({ message: 'Forbidden - localhost only' });
      }

      // Import and run discovery
      const { pollDexscreener } = await import('../trading/discovery');
      await pollDexscreener();
      
      // Get current pair count
      const pairCount = await db.select({ count: sql`count(*)` }).from(tradingPairs);
      
      res.json({ 
        success: true,
        message: 'Discovery refresh completed',
        pairCount: Number(pairCount[0]?.count || 0)
      });
    } catch (error) {
      console.error('Error refreshing discovery:', error);
      res.status(500).json({ message: 'Internal server error' });
    }
  });

  // Get admin status (enriched)
  app.get('/api/admin/status', async (req: Request, res: Response) => {
    try {
      const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
      if (!fromLocalhost) {
        return res.status(403).json({ message: 'Forbidden - localhost only' });
      }

      const [latest] = await db.select().from(botStates).orderBy(botStates.updatedTs);
      const pairCount = await db.select({ count: sql`count(*)` }).from(tradingPairs);

      const venuePortfolio = await (async () => { try { return await getPortfolioBalances(); } catch { return undefined; } })();
      res.json({
        isPaperTrading: process.env.ENABLE_LIVE_TRADING !== 'true',
        paused: process.env.BOT_PAUSED === 'true',
        botMode: (process.env.BOT_MODE || 'PRUDENT').toUpperCase(),
        bankrollUsd: latest?.bankrollUsd || 1000,
        dailyPnlUsd: latest?.dailyPnlUsd || 0,
        feesTodayUsd: latest?.feesTodayUsd || 0,
        lastUpdated: latest?.updatedTs,
        pairCount: Number(pairCount[0]?.count || 0),
        venuePortfolio,
        sweepPolicy: botState.sweepPolicy,
        environment: process.env.NODE_ENV,
        definitiveApiKey: process.env.DEF_API_KEY ? '***' + process.env.DEF_API_KEY.slice(-4) : 'Not set',
        birdeyeApiKey: process.env.BIRDEYE_API_KEY ? '***' + process.env.BIRDEYE_API_KEY.slice(-4) : 'Not set',
      });
    } catch (error) {
      console.error('Error getting admin status:', error);
      res.status(500).json({ message: 'Internal server error' });
    }
  });

  // Get/Set sweep policy
  app.get('/api/admin/sweep-policy', (req: Request, res: Response) => {
    const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
    if (!fromLocalhost) return res.status(403).json({ message: 'Forbidden - localhost only' });
    res.json(botState.sweepPolicy);
  });

  app.post('/api/admin/sweep-policy', (req: Request, res: Response) => {
    const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
    if (!fromLocalhost) return res.status(403).json({ message: 'Forbidden - localhost only' });
    const p = req.body || {};
    botState.sweepPolicy = {
      venueFloorUsd: Number(p.venueFloorUsd ?? botState.sweepPolicy.venueFloorUsd),
      venueCeilUsd: Number(p.venueCeilUsd ?? botState.sweepPolicy.venueCeilUsd),
      profitSweepPct: Number(p.profitSweepPct ?? botState.sweepPolicy.profitSweepPct),
      walletMinSol: Number(p.walletMinSol ?? botState.sweepPolicy.walletMinSol),
      enabled: Boolean(p.enabled ?? botState.sweepPolicy.enabled),
    } as any;
    res.json(botState.sweepPolicy);
  });

  // Preview sweep suggestion given portfolio
  app.get('/api/admin/sweep-preview', async (req: Request, res: Response) => {
    const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
    if (!fromLocalhost) return res.status(403).json({ message: 'Forbidden - localhost only' });
    const venue = await (async () => { try { return await getPortfolioBalances(); } catch { return undefined; } })();
    const policy = botState.sweepPolicy;
    const totalUsd = Number(venue?.totalUsd || 0);
    const over = Math.max(0, totalUsd - policy.venueCeilUsd);
    const under = Math.max(0, policy.venueFloorUsd - totalUsd);
    res.json({ totalUsd, over, under, policy });
  });

  // Set bot mode (DEGEN | PRUDENT)
  app.post('/api/admin/set-mode', async (req: Request, res: Response) => {
    try {
      const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
      if (!fromLocalhost) {
        return res.status(403).json({ message: 'Forbidden - localhost only' });
      }
      const bodyMode = String((req.body?.mode || req.query?.mode || '')).toUpperCase();
      if (bodyMode !== 'DEGEN' && bodyMode !== 'PRUDENT') {
        return res.status(400).json({ message: 'mode must be DEGEN or PRUDENT' });
      }
      process.env.BOT_MODE = bodyMode;
      res.json({ success: true, botMode: bodyMode });
    } catch (error) {
      console.error('Error setting mode:', error);
      res.status(500).json({ message: 'Internal server error' });
    }
  });

  // Local-only proxy to inspect Definitive responses (signed). Use for debugging shapes.
  app.get('/api/admin/def-proxy', async (req: Request, res: Response) => {
    try {
      const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
      if (!fromLocalhost) return res.status(403).json({ message: 'Forbidden - localhost only' });
      const path = String(req.query.path || '');
      if (!path.startsWith('/v2/')) return res.status(400).json({ message: 'path must start with /v2/' });
      const data = await defRequest('GET', path, { idempotent: true });
      res.json(data);
    } catch (e: any) {
      res.status(500).json({ message: 'proxy error', error: e?.message || String(e) });
    }
  });
}
