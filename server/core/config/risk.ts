/**
 * Risk management configuration
 * Defines base assets that should be treated as cash, not trading exposure
 */

export const BASE_ASSETS_BY_CHAIN: Record<string, Set<string>> = {
  solana: new Set([
    'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC only - bankroll
  ]),
  // ethereum: new Set([...]),
};

// Base asset symbols (for cases where we only have the symbol, not mint address)
export const BASE_ASSET_SYMBOLS: Record<string, Set<string>> = {
  solana: new Set([
    'USDC', // USDC only - bankroll
    'WLFI', // WLFI - manual trading position (not auto-traded)
  ]),
  // ethereum: new Set([...]),
};

export const isBaseAsset = (chainId: string, mint: string): boolean =>
  BASE_ASSETS_BY_CHAIN[chainId]?.has(mint) ?? false;

export const isBaseAssetBySymbol = (chainId: string, symbol: string): boolean =>
  BASE_ASSET_SYMBOLS[chainId]?.has(symbol) ?? false;

// Combined check for both mint address and symbol
export const isBaseAssetAny = (chainId: string, mint: string, symbol: string): boolean =>
  isBaseAsset(chainId, mint) || isBaseAssetBySymbol(chainId, symbol);

/**
 * Risk management constants
 */
export const RISK_CONFIG = {
  // Maximum percentage of bankroll that can be in trading positions
  MAX_EXPOSURE_PCT: 0.50, // 50%
  
  // Maximum percentage of bankroll in any single position
  MAX_POSITION_PCT: 0.12, // 12%
  
  // Minimum notional for any trade
  MIN_NOTIONAL_USD: 1.0,
} as const;
