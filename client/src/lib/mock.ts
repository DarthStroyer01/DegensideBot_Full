import { BotKpis, PairMetrics, OrderEvent, RiskConfig, Mode, EventType, Chain } from '@/types';
import { API } from './api';

// Mock data generators
const MOCK_PAIRS: PairMetrics[] = [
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
  },
];

class MockAPI implements API {
  private eventId = 0;
  private listeners: ((msg: OrderEvent | PairMetrics) => void)[] = [];
  private mockKpis: BotKpis = {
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

  private riskConfig: RiskConfig = {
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

  constructor() {
    this.startMockStream();
  }

  async getKpis(): Promise<BotKpis> {
    return Promise.resolve({ ...this.mockKpis });
  }

  async listPairs(params?: Record<string, any>): Promise<PairMetrics[]> {
    let pairs = [...MOCK_PAIRS];
    
    if (params?.minVolume) {
      pairs = pairs.filter(p => p.vol24hUsd >= params.minVolume);
    }
    if (params?.maxSpread) {
      pairs = pairs.filter(p => p.spreadBps <= params.maxSpread);
    }
    if (params?.chain) {
      pairs = pairs.filter(p => p.chain === params.chain);
    }
    
    return Promise.resolve(pairs);
  }

  async getPair(pairId: string): Promise<PairMetrics> {
    const pair = MOCK_PAIRS.find(p => p.pairId === pairId);
    if (!pair) throw new Error('Pair not found');
    return Promise.resolve({ ...pair });
  }

  async updateRisk(conf: Partial<RiskConfig>): Promise<RiskConfig> {
    this.riskConfig = { ...this.riskConfig, ...conf };
    return Promise.resolve({ ...this.riskConfig });
  }

  async listLogs(cursor?: string): Promise<{ events: OrderEvent[]; next?: string; }> {
    const events: OrderEvent[] = [];
    const now = Date.now();
    
    for (let i = 0; i < 20; i++) {
      events.push({
        id: `event_${this.eventId++}`,
        ts: now - (i * 30000),
        type: ['ORDER_PLACED', 'FILL', 'ORDER_CANCELED', 'MODE_SWITCH'][Math.floor(Math.random() * 4)] as EventType,
        pairId: MOCK_PAIRS[Math.floor(Math.random() * MOCK_PAIRS.length)].pairId,
        mode: ['RANGE', 'TREND', 'PAUSE'][Math.floor(Math.random() * 3)] as Mode,
        side: Math.random() > 0.5 ? 'buy' : 'sell',
        price: Math.random() * 100,
        size: Math.random() * 1000000,
        pnlAfterFees: Math.random() > 0.5 ? Math.random() * 50 : -Math.random() * 20
      });
    }
    
    return Promise.resolve({ events });
  }

  streamLive(onMessage: (msg: OrderEvent | PairMetrics) => void): () => void {
    this.listeners.push(onMessage);
    
    return () => {
      const index = this.listeners.indexOf(onMessage);
      if (index > -1) {
        this.listeners.splice(index, 1);
      }
    };
  }

  private startMockStream() {
    // Update prices every 2 seconds
    setInterval(() => {
      MOCK_PAIRS.forEach(pair => {
        // Jitter price ±0.5%
        const jitter = (Math.random() - 0.5) * 0.01;
        pair.price *= (1 + jitter);
        
        // Vary spread
        pair.spreadBps += (Math.random() - 0.5) * 10;
        pair.spreadBps = Math.max(20, Math.min(200, pair.spreadBps));
        
        // Update projected edge
        pair.projectedNetEdgeBps = Math.max(-5, pair.spreadBps - pair.makerFeeBps - 5 + (Math.random() - 0.5) * 10);
        
        this.listeners.forEach(listener => listener(pair));
      });
      
      // Update KPIs
      this.mockKpis.dailyPnlUsd += (Math.random() - 0.4) * 5;
      this.mockKpis.feesTodayUsd += Math.random() * 0.5;
      
    }, 2000);
    
    // Generate random events
    setInterval(() => {
      const event: OrderEvent = {
        id: `event_${this.eventId++}`,
        ts: Date.now(),
        type: ['ORDER_PLACED', 'FILL', 'ORDER_CANCELED'][Math.floor(Math.random() * 3)] as EventType,
        pairId: MOCK_PAIRS[Math.floor(Math.random() * MOCK_PAIRS.length)].pairId,
        mode: ['RANGE', 'TREND'][Math.floor(Math.random() * 2)] as Mode,
        side: Math.random() > 0.5 ? 'buy' : 'sell',
        price: Math.random() * 100,
        size: Math.random() * 1000000,
        pnlAfterFees: Math.random() > 0.6 ? Math.random() * 25 : -Math.random() * 10
      };
      
      this.listeners.forEach(listener => listener(event));
    }, 5000);
  }
}

export const mockAPI = new MockAPI();
