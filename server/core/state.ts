import { DEFAULT_RISK } from "./config";
import type { BotKpis, PairMetrics, RiskConfig } from "../shared/types";

export const botState = {
  startTime: Date.now(),
  lastTradeTime: null as number | null,
  tradesToday: 0,
  totalTrades: 0,
  successfulTrades: 0,
  failedTrades: 0,
  totalVolumeUsd: 0,
  risk: { ...DEFAULT_RISK } as RiskConfig,
  kpis: {
    bankrollUsd: 0, // Will be updated with real API data
    dailyPnlUsd: 0,
    feesTodayUsd: 0,
    activePairs: 0,
    modeCounts: { RANGE: 0, TREND: 0, PAUSE: 0 },
  } as BotKpis,
  pairs: new Map<string, PairMetrics>(),
  telemetry: {
    rejects: {
      edge: { sol: 0, eth: 0 },
      depth: { sol: 0, eth: 0 },
      slippage: { sol: 0, eth: 0 },
      atr: { sol: 0, eth: 0 },
      rateLimit: { sol: 0, eth: 0 },
    },
    fills: { sol: 0, eth: 0 },
  },
  sweepPolicy: {
    venueFloorUsd: 500,
    venueCeilUsd: 2500,
    profitSweepPct: 50,
    walletMinSol: 0.1,
    enabled: false,
  },
  venueCache: {
    totalUsd: 0,
    ts: 0,
  },
  desiredQtyOverrides: new Map<string, string>(),
};

// Burst smoothing: release times for newly discovered symbols
export const burstHoldback: Map<string, number> = new Map();


