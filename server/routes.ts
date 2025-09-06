import type { Express } from "express";
import { createServer, type Server } from "http";
import { registerKpiRoutes } from "./routes/kpis";
import { registerPairRoutes } from "./routes/pairs";
import { registerRiskRoutes } from "./routes/risk";
import { registerLogRoutes } from "./routes/logs";
import { registerHealthRoutes } from "./routes/health";
import { registerStream } from "./routes/stream";
import { registerAdminRoutes } from "./routes/admin";
import { registerAnalyticsRoutes } from "./routes/analytics";
import monitoringRouter from "./routes/monitoring";
import { cfg } from "./core/config";
import { forceClosePosition, emergencyForceClose } from "./trading/sell";
import { recoveryManager } from "./trading/recovery";
import { riskManager } from "./trading/risk";

// Mock trading bot data
interface BotKpis {
  bankrollUsd: number;
  dailyPnlUsd: number;
  feesTodayUsd: number;
  activePairs: number;
  modeCounts: Record<string, number>;
}

interface PairMetrics {
  pairId: string;
  chain: string;
  price: number;
  spreadBps: number;
  atrPct: number;
  vol24hUsd: number;
  depth2pctUsd: number;
  tokenAgeDays: number;
  projectedNetEdgeBps: number;
  makerFeeBps: number;
  takerFeeBps: number;
  estSlippageBps: number;
  mode: string;
  inventoryUsd: number;
  inventoryCapUsd: number;
  status: string;
}

interface OrderEvent {
  id: string;
  ts: number;
  type: string;
  pairId: string;
  mode: string;
  side?: string;
  price?: number;
  size?: number;
  mid?: number;
  spreadBps?: number;
  projectedNetEdgeBps?: number;
  feeBps?: number;
  maker?: boolean;
  reason?: string;
  invBefore?: number;
  invAfter?: number;
  pnlAfterFees?: number;
}

interface RiskConfig {
  maxInventoryPctPerToken: number;
  minEdgeBps: number;
  atrMinPct: number;
  midMoveBps: number;
  quoteTtlMs: number;
  nLosses: number;
  cooldownMin: number;
  cancelAckMs: number;
  throughBps: number;
  dailyLossCapPct: number;
  flattenOnCap: boolean;
  rugKillPct: number;
  rugWindowMin: number;
}

// Real data will be fetched from APIs and database

let riskConfig: RiskConfig = {
  maxInventoryPctPerToken: 15,
  minEdgeBps: 5,
  atrMinPct: 0.01,
  midMoveBps: 10,
  quoteTtlMs: 5000,
  nLosses: 3,
  cooldownMin: 10,
  cancelAckMs: 1000,
  throughBps: 20,
  dailyLossCapPct: 5,
  flattenOnCap: true,
  rugKillPct: 15,
  rugWindowMin: 5
};

// Real events will be fetched from database

export async function registerRoutes(app: Express): Promise<Server> {
  const httpServer = createServer(app);
  registerKpiRoutes(app);
  registerPairRoutes(app);
  registerRiskRoutes(app);
  registerLogRoutes(app);
  registerHealthRoutes(app);
  registerAdminRoutes(app);
  registerAnalyticsRoutes(app);
  app.use('/api/monitoring', monitoringRouter);
  registerStream(app, httpServer);

  // Local-only admin toggle for live trading
  app.post('/api/admin/toggle-live', (req: any, res: any) => {
    // rudimentary guard: only allow from localhost and require password in env DEF_API_KEY as proxy secret
    const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
    const pwd = req.body?.password || req.query?.password;
    if (!fromLocalhost) return res.status(403).json({ message: 'Forbidden' });
    if (!pwd || typeof pwd !== 'string') return res.status(400).json({ message: 'Missing password' });
    if (pwd !== (process.env.ADMIN_PASSWORD || cfg.definitive.apiKey)) return res.status(401).json({ message: 'Unauthorized' });
    (cfg as any).safety.enableLiveTrading = !(cfg as any).safety.enableLiveTrading;
    res.json({ enableLiveTrading: (cfg as any).safety.enableLiveTrading });
  });

  // Force close stuck position endpoint
  app.post('/api/admin/force-close', async (req: any, res: any) => {
    // Same security as toggle-live
    const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
    const pwd = req.body?.password || req.query?.password;
    if (!fromLocalhost) return res.status(403).json({ message: 'Forbidden' });
    if (!pwd || typeof pwd !== 'string') return res.status(400).json({ message: 'Missing password' });
    if (pwd !== (process.env.ADMIN_PASSWORD || cfg.definitive.apiKey)) return res.status(401).json({ message: 'Unauthorized' });
    
    const { pairId, reason } = req.body;
    if (!pairId || typeof pairId !== 'string') {
      return res.status(400).json({ message: 'Missing pairId' });
    }

    try {
      const success = await forceClosePosition(pairId, reason || 'Manual force close');
      res.json({ success, pairId, reason: reason || 'Manual force close' });
    } catch (error) {
      console.error('Force close error:', error);
      res.status(500).json({ message: 'Force close failed', error: String(error) });
    }
  });

  // Emergency force close endpoint with maximum slippage
  app.post('/api/admin/emergency-force-close', async (req: any, res: any) => {
    // Same security as toggle-live
    const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
    const pwd = req.body?.password || req.query?.password;
    if (!fromLocalhost) return res.status(403).json({ message: 'Forbidden' });
    if (!pwd || typeof pwd !== 'string') return res.status(400).json({ message: 'Missing password' });
    if (pwd !== (process.env.ADMIN_PASSWORD || cfg.definitive.apiKey)) return res.status(401).json({ message: 'Unauthorized' });
    
    const { pairId, reason } = req.body;
    if (!pairId || typeof pairId !== 'string') {
      return res.status(400).json({ message: 'Missing pairId' });
    }

    try {
      const success = await emergencyForceClose(pairId, reason || 'Emergency force close');
      res.json({ success, pairId, reason: reason || 'Emergency force close' });
    } catch (error) {
      console.error('Emergency force close error:', error);
      res.status(500).json({ message: 'Emergency force close failed', error: String(error) });
    }
  });

    // Recovery mode reset endpoint
    app.post('/api/admin/reset-recovery', async (req: any, res: any) => {
      // Same security as toggle-live
      const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
      const pwd = req.body?.password || req.query?.password;
      if (!fromLocalhost) return res.status(403).json({ message: 'Forbidden' });
      if (!pwd || typeof pwd !== 'string') return res.status(400).json({ message: 'Missing password' });
      if (pwd !== (process.env.ADMIN_PASSWORD || cfg.definitive.apiKey)) return res.status(401).json({ message: 'Unauthorized' });

      try {
        recoveryManager.resetRecoveryMode();
        res.json({ success: true, message: 'Recovery mode reset successfully' });
      } catch (error) {
        console.error('Recovery reset error:', error);
        res.status(500).json({ message: 'Recovery reset failed', error: String(error) });
      }
    });

    // Risk manager sync endpoint
    app.post('/api/admin/sync-risk', async (req: any, res: any) => {
      // Same security as toggle-live
      const fromLocalhost = (req.ip === '127.0.0.1' || req.ip === '::1' || req.hostname === 'localhost');
      const pwd = req.body?.password || req.query?.password;
      if (!fromLocalhost) return res.status(403).json({ message: 'Forbidden' });
      if (!pwd || typeof pwd !== 'string') return res.status(400).json({ message: 'Missing password' });
      if (pwd !== (process.env.ADMIN_PASSWORD || cfg.definitive.apiKey)) return res.status(401).json({ message: 'Unauthorized' });

      try {
        await riskManager.syncWithPortfolio();
        const summary = riskManager.getRiskSummary();
        const positions = riskManager.getPositions();
        res.json({ 
          success: true, 
          message: 'Risk manager synced with portfolio successfully',
          summary,
          positions,
          bankroll: riskManager.getBankroll()
        });
      } catch (error) {
        console.error('Risk sync error:', error);
        res.status(500).json({ message: 'Risk sync failed', error: String(error) });
      }
    });

  return httpServer;
}
