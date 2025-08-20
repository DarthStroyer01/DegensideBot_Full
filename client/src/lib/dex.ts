import { config } from '@/config';
import { PairMetrics, Chain } from '@/types';
import { mockAPI } from './mock';

export interface DexFilters {
  query?: string;
  minVolume?: number;
  maxSpread?: number;
  minDepth?: number;
  minAge?: number;
  chain?: Chain;
}

export async function searchPairs(filters: DexFilters = {}): Promise<PairMetrics[]> {
  if (config.DATASOURCE === 'MOCK') {
    return mockAPI.listPairs(filters);
  }
  
  // Real Dexscreener implementation would go here
  const params = new URLSearchParams();
  if (filters.query) params.set('q', filters.query);
  if (filters.minVolume) params.set('minVolume', filters.minVolume.toString());
  if (filters.chain) params.set('chain', filters.chain);
  
  const response = await fetch(`${config.DEXSCREENER_BASE}/latest/dex/search?${params}`);
  const data = await response.json();
  
  // Transform Dexscreener format to our PairMetrics format
  return data.pairs?.map((pair: any): PairMetrics => ({
    pairId: `${pair.baseToken.symbol}/${pair.quoteToken.symbol}`,
    chain: pair.chainId.toUpperCase() as Chain,
    price: parseFloat(pair.priceNative),
    spreadBps: 50, // Default, would need to calculate from orderbook
    atrPct: 0.02, // Default, would need historical data
    vol24hUsd: parseFloat(pair.volume.h24),
    depth2pctUsd: parseFloat(pair.liquidity?.usd || '0'),
    tokenAgeDays: Math.floor((Date.now() - pair.pairCreatedAt) / (1000 * 60 * 60 * 24)),
    projectedNetEdgeBps: 0, // Would need to calculate
    makerFeeBps: 2.5,
    takerFeeBps: 7.5,
    estSlippageBps: 10,
    mode: 'PAUSE' as const,
    inventoryUsd: 0,
    inventoryCapUsd: 1000,
    status: 'OK' as const
  })) || [];
}
