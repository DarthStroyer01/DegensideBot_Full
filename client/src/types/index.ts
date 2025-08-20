export type Mode = 'RANGE' | 'TREND' | 'PAUSE';
export type EventType = 'ORDER_PLACED'|'ORDER_CANCELED'|'FILL'|'MODE_SWITCH'|'RISK_TRIP'|'API_WARN'|'PAUSE'|'RESUME';
export type Chain = 'SOL'|'ETH'|'BSC'|'BASE'|'ARBITRUM'|'POLY';

export interface PairMetrics {
  pairId: string;           // e.g., "BONK/SOL"
  chain: Chain;
  price: number;
  spreadBps: number;
  atrPct: number;           // % (0.0012 = 0.12%)
  vol24hUsd: number;
  depth2pctUsd: number;     // liquidity within 2% band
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
  reason?: string;          // 'mid_move','ttl','inventory','risk','replace','flatten'
  invBefore?: number;
  invAfter?: number;
  pnlAfterFees?: number;    // only on FILL
}

export interface BotKpis {
  bankrollUsd: number;
  dailyPnlUsd: number;
  feesTodayUsd: number;
  activePairs: number;
  modeCounts: Record<Mode, number>;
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
  rugKillPct: number;           // e.g. 15% drop in 5m
  rugWindowMin: number;         // e.g. 5
}

export interface AppSettings {
  apiBaseUrl: string;
  wsUrl: string;
  dataSource: 'MOCK' | 'REAL';
  dexscreenerBase: string;
  theme: 'light' | 'dark';
  timezone: string;
  precision: number;
  persistSettings: boolean;
}
