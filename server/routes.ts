import type { Express } from "express";
import { createServer, type Server } from "http";
import { WebSocketServer } from 'ws';
import { storage } from "./storage";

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

// Mock data
const mockKpis: BotKpis = {
  bankrollUsd: 12847.32,
  dailyPnlUsd: 287.45,
  feesTodayUsd: 34.21,
  activePairs: 8,
  modeCounts: {
    RANGE: 6,
    TREND: 2,
    PAUSE: 0
  }
};

const mockPairs: PairMetrics[] = [
  {
    pairId: 'BONK/SOL',
    chain: 'SOL',
    price: 0.00002847,
    spreadBps: 67,
    atrPct: 0.024,
    vol24hUsd: 2100000,
    depth2pctUsd: 45000,
    tokenAgeDays: 156,
    projectedNetEdgeBps: 12.4,
    makerFeeBps: 2.5,
    takerFeeBps: 7.5,
    estSlippageBps: 8.2,
    mode: 'RANGE',
    inventoryUsd: 847.23,
    inventoryCapUsd: 2000,
    status: 'OK'
  },
  {
    pairId: 'WIF/SOL',
    chain: 'SOL',
    price: 3.47,
    spreadBps: 89,
    atrPct: 0.031,
    vol24hUsd: 1800000,
    depth2pctUsd: 67000,
    tokenAgeDays: 89,
    projectedNetEdgeBps: 8.7,
    makerFeeBps: 2.5,
    takerFeeBps: 7.5,
    estSlippageBps: 12.1,
    mode: 'TREND',
    inventoryUsd: 1234.56,
    inventoryCapUsd: 2500,
    status: 'OK'
  },
  {
    pairId: 'PEPE/ETH',
    chain: 'ETH',
    price: 0.00001234,
    spreadBps: 124,
    atrPct: 0.045,
    vol24hUsd: 890000,
    depth2pctUsd: 23000,
    tokenAgeDays: 234,
    projectedNetEdgeBps: 3.2,
    makerFeeBps: 5.0,
    takerFeeBps: 15.0,
    estSlippageBps: 18.5,
    mode: 'PAUSE',
    inventoryUsd: 567.89,
    inventoryCapUsd: 1500,
    status: 'COOLDOWN'
  }
];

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

let eventId = 0;
const generateMockEvent = (): OrderEvent => ({
  id: `event_${eventId++}`,
  ts: Date.now(),
  type: ['ORDER_PLACED', 'FILL', 'ORDER_CANCELED', 'MODE_SWITCH'][Math.floor(Math.random() * 4)],
  pairId: mockPairs[Math.floor(Math.random() * mockPairs.length)].pairId,
  mode: ['RANGE', 'TREND'][Math.floor(Math.random() * 2)],
  side: Math.random() > 0.5 ? 'buy' : 'sell',
  price: Math.random() * 100,
  size: Math.random() * 1000000,
  pnlAfterFees: Math.random() > 0.6 ? Math.random() * 25 : -Math.random() * 10
});

export async function registerRoutes(app: Express): Promise<Server> {
  const httpServer = createServer(app);
  
  // WebSocket setup - disabled temporarily to avoid conflicts with Vite HMR
  // const wss = new WebSocketServer({ server: httpServer });
  
  // wss.on('connection', (ws) => {
  //   console.log('WebSocket client connected');
  //   
  //   // Send initial data
  //   ws.send(JSON.stringify({ type: 'connected' }));
  //   
  //   // Send periodic updates
  //   const interval = setInterval(() => {
  //     // Update pair prices
  //     mockPairs.forEach(pair => {
  //       const jitter = (Math.random() - 0.5) * 0.01;
  //       pair.price *= (1 + jitter);
  //       pair.spreadBps += (Math.random() - 0.5) * 10;
  //       pair.spreadBps = Math.max(20, Math.min(200, pair.spreadBps));
  //       pair.projectedNetEdgeBps = Math.max(-5, pair.spreadBps - pair.makerFeeBps - 5 + (Math.random() - 0.5) * 10);
  //       
  //       ws.send(JSON.stringify(pair));
  //     });
  //     
  //     // Send random events
  //     if (Math.random() > 0.7) {
  //       const event = generateMockEvent();
  //       ws.send(JSON.stringify(event));
  //     }
  //   }, 2000);
  //   
  //   ws.on('close', () => {
  //     clearInterval(interval);
  //     console.log('WebSocket client disconnected');
  //   });
  // });

  // API Routes
  app.get('/api/kpis', (req, res) => {
    // Add some variance to the KPIs
    const kpis = { ...mockKpis };
    kpis.dailyPnlUsd += (Math.random() - 0.4) * 5;
    kpis.feesTodayUsd += Math.random() * 0.5;
    res.json(kpis);
  });

  app.get('/api/pairs', (req, res) => {
    let pairs = [...mockPairs];
    
    // Apply filters
    if (req.query.minVolume) {
      pairs = pairs.filter(p => p.vol24hUsd >= parseFloat(req.query.minVolume as string));
    }
    if (req.query.maxSpread) {
      pairs = pairs.filter(p => p.spreadBps <= parseFloat(req.query.maxSpread as string));
    }
    if (req.query.chain) {
      pairs = pairs.filter(p => p.chain === req.query.chain);
    }
    
    res.json(pairs);
  });

  app.get('/api/pairs/:pairId', (req, res) => {
    const pair = mockPairs.find(p => p.pairId === req.params.pairId);
    if (!pair) {
      return res.status(404).json({ error: 'Pair not found' });
    }
    res.json(pair);
  });

  app.get('/api/risk', (req, res) => {
    res.json(riskConfig);
  });

  app.post('/api/risk', (req, res) => {
    riskConfig = { ...riskConfig, ...req.body };
    res.json(riskConfig);
  });

  app.get('/api/logs', (req, res) => {
    const events: OrderEvent[] = [];
    const now = Date.now();
    
    for (let i = 0; i < 50; i++) {
      events.push({
        ...generateMockEvent(),
        ts: now - (i * 30000)
      });
    }
    
    res.json({ events });
  });

  // Health check
  app.get('/api/health', (req, res) => {
    res.json({ 
      status: 'healthy', 
      timestamp: Date.now(),
      environment: process.env.NODE_ENV || 'development'
    });
  });

  return httpServer;
}
