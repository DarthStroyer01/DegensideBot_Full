import { isBaseAsset } from '../config/risk';

/**
 * Position type for risk calculations
 */
export interface Position {
  chainId: string;
  baseMint: string;
  symbol: string;
  notional: number;
}

/**
 * Compute bankroll (equity) = cash only (USDC for your preference)
 * Non-base positions are not added to bankroll, only to exposure
 */
export function computeBankroll(positions: Position[], cashNotional: number): number {
  // For USDC-only bankroll, just return cash (USDC)
  // Non-base positions are tracked separately in exposure
  return cashNotional;
}

/**
 * Compute exposure (only non-base positions)
 */
export function computeExposure(positions: Position[]): number {
  return positions
    .filter(p => !isBaseAsset(p.chainId, p.baseMint))
    .reduce((sum, p) => sum + p.notional, 0);
}

/**
 * Calculate available capital for new positions
 */
export function availableToDeploy(args: {
  positions: Position[];
  cashNotional: number;       // e.g., USDC balance marked in USD
  capPct: number;             // e.g., 0.50 for 50%
}): number {
  const bankroll = computeBankroll(args.positions, args.cashNotional);
  const exposure = computeExposure(args.positions);
  const capUsd = args.capPct * bankroll;
  return Math.max(0, capUsd - exposure);
}

/**
 * Check if we can open a new position
 */
export function canOpenNewPosition(params: {
  chainId: string;
  positions: Position[];
  cashNotional: number;
  capPct: number;
  requiredNotional: number;  // target size for this entry
}): boolean {
  const avail = availableToDeploy(params);
  return avail >= params.requiredNotional;
}

/**
 * Log risk calculation details
 */
export function logRiskCalculation(positions: Position[], cashNotional: number, capPct: number): void {
  const bankroll = computeBankroll(positions, cashNotional);
  const exposure = computeExposure(positions);
  const avail = availableToDeploy({ positions, cashNotional, capPct });
  
  console.log(`[risk] Bankroll: $${bankroll.toFixed(2)} (USDC only)`);
  console.log(`[risk] Exposure: $${exposure.toFixed(2)} (non-base positions only)`);
  console.log(`[risk] Cap: ${(capPct * 100).toFixed(0)}% = $${(capPct * bankroll).toFixed(2)}`);
  console.log(`[risk] Available to deploy: $${avail.toFixed(2)}`);
  
  // Log base assets that were ignored
  const baseAssets = positions.filter(p => isBaseAsset(p.chainId, p.baseMint));
  if (baseAssets.length > 0) {
    console.log(`[risk] Ignoring base assets in exposure:`);
    baseAssets.forEach(p => {
      console.log(`[risk]   - ${p.symbol} (mint=${p.baseMint}, notional=$${p.notional.toFixed(2)})`);
    });
  }
}
