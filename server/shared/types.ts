export type Mode = 'RANGE' | 'TREND' | 'PAUSE' | 'SNIPE';
export type EventType = 'ORDER_PLACED'|'ORDER_CANCELED'|'FILL'|'MODE_SWITCH'|'RISK_TRIP'|'API_WARN'|'PAUSE'|'RESUME';

export interface BotKpis {
  bankrollUsd: number;
  dailyPnlUsd: number;
  feesTodayUsd: number;
  activePairs: number;
  modeCounts: Record<Mode, number>;
}

export interface PairMetrics {
  pairId: string;
  chain: 'SOL'|'ETH'|'BSC'|'BASE'|'ARBITRUM'|'POLY';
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
  mode: Mode;
  inventoryUsd: number;
  inventoryCapUsd: number;
  status: 'OK' | 'HOSTILE' | 'COOLDOWN';
}

export interface OrderEvent {
  id: string;
  ts: number;
  type: EventType;
  pairId: string;
  mode: Mode;
  side?: 'bid'|'ask'|'buy'|'sell';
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
  orderId?: string;
  simulated?: boolean;
}

export interface RiskConfig {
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
  minDepth2pctUsd: number;
  minVol24hUsd: number;
  maxPriceImpactBps: number;
  maxSlippageBps: number;
}


