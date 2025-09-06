import { db } from "../db/drizzle";
import { orderEvents, tradingPairs } from "../db/schema";
import { eq } from "drizzle-orm";
import { riskManager } from "./risk";

// Position tracking per token
export interface Position {
  pairId: string;
  baseQty: number;           // Amount of base token held
  avgCostUsd: number;        // Average cost basis in USD
  lastSeenUsd: number;       // Last known price
  maxSeenUsd: number;        // Highest price seen (for trailing stops)
  openedAt: number;          // Timestamp when position opened
  lastUpdateAt: number;      // Last update timestamp
  hit?: Set<number>;         // Which TP bands have been hit
}

// Exit configuration
export const exits = {
  tpBands: [
    { gain: 0.015, pct: 0.25 },  // TP1: +1.5% → sell 25%
    { gain: 0.03,  pct: 0.40 },  // TP2: +3%   → sell 40%
    { gain: 0.05,  pct: 1.0 }    // TP3: +5%   → sell rest
  ],
  hardSL: 0.02,                  // Hard stop-loss: -2%
  trailArmGain: 0.01,           // Arm trailing earlier at +1%
  trailDistance: 0.0075,        // 0.75% trailing stop
  timeStops: [
    { ageH: 2.0, pct: 0.5 },    // After 2h → sell 50% (more reasonable for live trading)
    { ageH: 4.0, pct: 1.0 }     // After 4h → flatten (more reasonable for live trading)
  ],
  posCapPct: 0.12,              // Position cap: 12% of bankroll
  trimToPct: 0.08,              // Trim to: 8% of bankroll
  dailyStopPct: 0.025           // Daily stop: -2.5%
};

// SOL Fee Protection: Always keep minimum 0.1 SOL for transaction fees
// This prevents the bot from becoming inoperable due to lack of gas fees

// Exit decision types
export type ExitDecision =
  | { kind: 'TP'; pctToSell: number; reason: string }
  | { kind: 'SL'; pctToSell: number; reason: string }
  | { kind: 'TRAIL'; pctToSell: number; reason: string }
  | { kind: 'TIME'; pctToSell: number; reason: string }
  | { kind: 'TRIM'; pctToSell: number; reason: string }
  | { kind: 'DAILY_STOP'; pctToSell: number; reason: string }
  | { kind: 'SMALL_PROFIT'; pctToSell: number; reason: string }
  | { kind: 'FORCE_CLOSE'; pctToSell: number; reason: string }
  | { kind: 'NONE' };

// In-memory position book
class PositionBook {
  private positions = new Map<string, Position>();

  // Get position for a pair
  getPosition(pairId: string): Position | undefined {
    return this.positions.get(pairId);
  }

  // Update position on buy fill
  onBuyFill(pairId: string, baseQty: number, priceUsd: number, notionalUsd: number): void {
    const existing = this.positions.get(pairId);
    const now = Date.now();

    if (existing) {
      // Add to existing position
      const totalQty = existing.baseQty + baseQty;
      const totalCost = (existing.baseQty * existing.avgCostUsd) + notionalUsd;
      const newAvgCost = totalCost / totalQty;

      this.positions.set(pairId, {
        ...existing,
        baseQty: totalQty,
        avgCostUsd: newAvgCost,
        lastSeenUsd: priceUsd,
        maxSeenUsd: Math.max(existing.maxSeenUsd, priceUsd),
        lastUpdateAt: now
      });
    } else {
      // New position
      this.positions.set(pairId, {
        pairId,
        baseQty,
        avgCostUsd: notionalUsd / baseQty,
        lastSeenUsd: priceUsd,
        maxSeenUsd: priceUsd,
        openedAt: now,
        lastUpdateAt: now,
        hit: new Set()
      });
    }

    console.log(`[position] Updated ${pairId}: qty=${baseQty} @ $${priceUsd} avgCost=$${this.positions.get(pairId)?.avgCostUsd.toFixed(6)}`);
    
    // Note: Risk manager is synced with actual portfolio, not individual trades
    // This prevents double-counting when reconciling existing positions
  }

  // Update position on sell fill
  onSellFill(pairId: string, baseQty: number, priceUsd: number): void {
    const existing = this.positions.get(pairId);
    if (!existing) {
      console.warn(`[position] Sell fill for unknown position: ${pairId}`);
      return;
    }

    const remainingQty = existing.baseQty - baseQty;
    const now = Date.now();

    if (remainingQty <= 0.000001) {
      // Position closed
      this.positions.delete(pairId);
      console.log(`[position] Closed ${pairId}: sold ${baseQty} @ $${priceUsd}`);
      
      // Update risk manager - position closed
      const tokenSymbol = pairId.split('/')[0];
      riskManager.updateTokenPosition(tokenSymbol, 0);
      console.log(`[position] Updated risk manager: ${tokenSymbol} = $0 (closed)`);
    } else {
      // Partial sell
      this.positions.set(pairId, {
        ...existing,
        baseQty: remainingQty,
        lastSeenUsd: priceUsd,
        maxSeenUsd: Math.max(existing.maxSeenUsd, priceUsd),
        lastUpdateAt: now
      });
      console.log(`[position] Partial sell ${pairId}: sold ${baseQty} @ $${priceUsd}, remaining=${remainingQty}`);
      
      // Update risk manager with remaining position value
      const remainingValueUsd = remainingQty * priceUsd;
      const tokenSymbol = pairId.split('/')[0];
      riskManager.updateTokenPosition(tokenSymbol, remainingValueUsd);
      console.log(`[position] Updated risk manager: ${tokenSymbol} = $${remainingValueUsd.toFixed(2)} (partial sell)`);
    }
  }

  // Update position on price tick
  onPriceTick(pairId: string, priceUsd: number): void {
    const existing = this.positions.get(pairId);
    if (!existing) return;

    this.positions.set(pairId, {
      ...existing,
      lastSeenUsd: priceUsd,
      maxSeenUsd: Math.max(existing.maxSeenUsd, priceUsd),
      lastUpdateAt: Date.now()
    });
    
    // Update risk manager with current position value
    const positionValueUsd = existing.baseQty * priceUsd;
    const tokenSymbol = pairId.split('/')[0];
    riskManager.updateTokenPosition(tokenSymbol, positionValueUsd);
  }

  // Mark TP band as hit
  markTpHit(pairId: string, gain: number): void {
    const existing = this.positions.get(pairId);
    if (!existing) return;

    const hit = existing.hit || new Set();
    hit.add(gain);
    
    this.positions.set(pairId, {
      ...existing,
      hit
    });
  }

  // Get all positions
  getAllPositions(): Position[] {
    return Array.from(this.positions.values());
  }

  // Get total position value
  getTotalValue(): number {
    return this.getAllPositions().reduce((sum, pos) => {
      return sum + (pos.baseQty * pos.lastSeenUsd);
    }, 0);
  }
}

// Global position book instance
export const positionBook = new PositionBook();

// Standalone function to mark TP band as hit
export function markTpHit(pairId: string, gain: number): void {
  positionBook.markTpHit(pairId, gain);
}

// Position reconciliation system
export interface PortfolioPosition {
  symbol: string;
  baseAddress: string;
  quoteAddress: string;
  baseQty: number;
  avgCostUsd: number;
  currentPriceUsd: number;
  chain: string;
}

/**
 * Reconcile in-memory position book with actual portfolio
 * This is critical for bot restarts to know about existing positions
 */
export async function reconcilePositions(): Promise<{
  synced: number;
  discrepancies: string[];
  errors: string[];
}> {
  const discrepancies: string[] = [];
  const errors: string[] = [];
  let synced = 0;

  try {
    console.log('[position] Starting position reconciliation...');
    
    // Get actual portfolio positions from Definitive
    const { getPortfolioBalances } = await import('./adapters/definitive/trading');
    const portfolio = await getPortfolioBalances();
    
    if (!portfolio || !Array.isArray(portfolio.items)) {
      console.warn('[position] No portfolio data available for reconciliation');
      return { synced: 0, discrepancies: [], errors: ['No portfolio data available'] };
    }

    // Get all trading pairs from database for symbol mapping
    const { db } = await import('../db/drizzle');
    const { tradingPairs } = await import('../db/schema');
    const pairs = await db.select().from(tradingPairs);
    
    // Create mapping from base symbol to pair (e.g., "TROLL" -> "TROLL/USDC")
    const pairMap = new Map();
    for (const pair of pairs) {
      const baseSymbol = pair.symbol.split('/')[0]; // Extract base symbol from "TROLL/USDC"
      pairMap.set(baseSymbol, pair);
    }
    
    console.log(`[position] Created symbol mapping for ${pairMap.size} pairs`);
    console.log(`[position] Portfolio items: ${portfolio.items.map(i => i.symbol).join(', ')}`);

    // Process each portfolio position
    for (const item of portfolio.items) {
      try {
        if (!item.symbol || !item.amount || item.amount <= 0) {
          continue; // Skip zero or invalid positions
        }

        const pair = pairMap.get(item.symbol);
        if (!pair) {
          console.warn(`[position] No pair found for portfolio symbol: ${item.symbol}`);
          continue;
        }

        const currentPrice = item.usdValue / item.amount;
        // Estimate entry price based on P&L data if available
        let avgCost = currentPrice;
        if (item.profitAndLossPercent && Math.abs(item.profitAndLossPercent) > 0.001) {
          // If we have P&L data, estimate entry price: entry = current / (1 + pnlPercent)
          avgCost = currentPrice / (1 + item.profitAndLossPercent / 100);
          console.log(`[position] Estimated entry for ${item.symbol}: current=$${currentPrice.toFixed(6)}, pnl=${item.profitAndLossPercent.toFixed(2)}%, entry=$${avgCost.toFixed(6)}`);
        } else {
          console.log(`[position] No P&L data for ${item.symbol}, using current price as entry: $${currentPrice.toFixed(6)}`);
        }
        
        // Update position book using the full pair symbol
        positionBook.onBuyFill(
          pair.symbol, // Use full pair symbol like "TROLL/USDC"
          item.amount,
          currentPrice,
          item.usdValue
        );

        // Note: Risk manager is already synced with portfolio during startup
        // Don't override the total portfolio values here
        console.log(`[position] Synced position: ${pair.symbol} qty=${item.amount.toFixed(6)} @ $${currentPrice.toFixed(6)} (position book updated)`);
        synced++;

      } catch (error) {
        const errorMsg = `Failed to sync position ${item.symbol}: ${error}`;
        console.error(`[position] ${errorMsg}`);
        errors.push(errorMsg);
      }
    }

    // Check for positions in memory that don't exist in portfolio
    const memoryPositions = positionBook.getAllPositions();
    for (const memPos of memoryPositions) {
      const portfolioPos = portfolio.items.find(p => p.symbol === memPos.pairId);
      if (!portfolioPos || portfolioPos.amount <= 0) {
        const msg = `Memory position ${memPos.pairId} not found in portfolio - clearing`;
        console.warn(`[position] ${msg}`);
        discrepancies.push(msg);
        
        // Clear the position from memory
        positionBook.onSellFill(memPos.pairId, memPos.baseQty, memPos.lastSeenUsd);
      }
    }

    console.log(`[position] Reconciliation complete: ${synced} positions synced, ${discrepancies.length} discrepancies, ${errors.length} errors`);

  } catch (error) {
    const errorMsg = `Position reconciliation failed: ${error}`;
    console.error(`[position] ${errorMsg}`);
    errors.push(errorMsg);
  }

  return { synced, discrepancies, errors };
}

/**
 * Get position summary for monitoring
 */
export function getPositionSummary(): {
  totalPositions: number;
  totalValueUsd: number;
  positions: Array<{
    symbol: string;
    qty: number;
    avgCost: number;
    currentPrice: number;
    pnlPct: number;
    valueUsd: number;
  }>;
} {
  const positions = positionBook.getAllPositions();
  const summary = {
    totalPositions: positions.length,
    totalValueUsd: 0,
    positions: positions.map(pos => {
      const valueUsd = pos.baseQty * pos.lastSeenUsd;
      const pnlPct = pos.avgCostUsd > 0 ? ((pos.lastSeenUsd / pos.avgCostUsd) - 1) * 100 : 0;
      
      return {
        symbol: pos.pairId,
        qty: pos.baseQty,
        avgCost: pos.avgCostUsd,
        currentPrice: pos.lastSeenUsd,
        pnlPct,
        valueUsd
      };
    })
  };

  summary.totalValueUsd = summary.positions.reduce((sum, pos) => sum + pos.valueUsd, 0);
  return summary;
}

// Exit evaluator function
export function evaluateExits(
  pos: Position, 
  priceUsd: number, 
  bankrollUsd: number, 
  dailyPnlUsd: number
): ExitDecision {
  // Price guard: don't evaluate exits without a real price
  if (priceUsd == null || !Number.isFinite(priceUsd) || priceUsd <= 0 || priceUsd === 0.1) {
    console.log(`[exits] ${pos.pairId}: no live price (${priceUsd}) — skipping`);
    return { kind: 'NONE', reason: 'NO_LIVE_PRICE', pctToSell: 0 };
  }

  const gain = (priceUsd - pos.avgCostUsd) / pos.avgCostUsd;
  const ageH = (Date.now() - pos.openedAt) / 3_600_000;
  const notional = pos.baseQty * priceUsd;

  // Scalp trims for fast intraday swings (general across all coins)
  // Goal: monetize small moves quickly, before regular TP bands
  if (notional >= 10) {
    // Quick scalp: +1.5% gain and age < 30m → sell 20%
    if (gain >= 0.015 && ageH < 0.5) {
      return {
        kind: 'TP',
        pctToSell: 0.20,
        reason: `Scalp: ${(gain * 100).toFixed(1)}% gain <30m`
      };
    }
    // Follow-up scalp: +3% gain and age < 90m → sell 35%
    if (gain >= 0.03 && ageH < 1.5) {
      return {
        kind: 'TP',
        pctToSell: 0.35,
        reason: `Scalp2: ${(gain * 100).toFixed(1)}% gain <90m`
      };
    }
  }

     // Debug logging for exit evaluation
   console.log(`[exits] Evaluating ${pos.pairId}: gain=${(gain * 100).toFixed(2)}%, age=${ageH.toFixed(2)}h, notional=$${notional.toFixed(2)}, price=$${priceUsd.toFixed(6)}`);

   // Sanity check: ensure all prices are in same units (USDC per BASE)
   if (!Number.isFinite(pos.avgCostUsd) || !Number.isFinite(pos.maxSeenUsd)) {
     console.warn(`[exits] Invalid prices for ${pos.pairId}: entry=$${pos.avgCostUsd}, max=$${pos.maxSeenUsd}`);
     return { kind: 'NONE' };
   }

  // Daily circuit breaker
  if (dailyPnlUsd <= -exits.dailyStopPct * bankrollUsd) {
    const decision = { 
      kind: 'DAILY_STOP', 
      pctToSell: 1,
      reason: `Daily PnL ${dailyPnlUsd.toFixed(2)} <= -${(exits.dailyStopPct * 100).toFixed(1)}% of bankroll`
    };
    console.log(`[exits] DAILY_STOP decision for ${pos.pairId}: ${decision.reason}`);
    return decision;
  }

  // Hard stop-loss
  if (gain <= -exits.hardSL) {
    // Special case for SOL - keep minimum for transaction fees
    if (pos.pairId === 'SOL/USDC') {
      const minSolForFees = 0.1; // Keep 0.1 SOL for fees (~$20)
      const currentSol = pos.baseQty;
      const sellAmount = Math.max(0, currentSol - minSolForFees);
      
      if (sellAmount > 0) {
        const pctToSell = sellAmount / currentSol;
        const decision = { 
          kind: 'SL', 
          pctToSell: pctToSell,
          reason: `Loss ${(gain * 100).toFixed(1)}% <= -${(exits.hardSL * 100).toFixed(1)}% stop, but keeping ${minSolForFees} SOL for fees`
        };
        console.log(`[exits] SOL SL decision for ${pos.pairId}: ${decision.reason}`);
        return decision;
      } else {
        // Not enough SOL to sell after keeping fee buffer
        console.log(`[exits] SOL ${pos.pairId}: Loss ${(gain * 100).toFixed(1)}% but keeping all ${currentSol.toFixed(3)} SOL for fees`);
        return { kind: 'NONE' };
      }
    }
    
    // Regular stop-loss for non-SOL assets
    const decision = { 
      kind: 'SL', 
      pctToSell: 1,
      reason: `Loss ${(gain * 100).toFixed(1)}% <= -${(exits.hardSL * 100).toFixed(1)}% stop`
    };
    console.log(`[exits] SL decision for ${pos.pairId}: ${decision.reason}`);
    return decision;
  }

  // Trailing stop
  if (pos.maxSeenUsd >= pos.avgCostUsd * (1 + exits.trailArmGain)) {
    const trailStop = pos.maxSeenUsd * (1 - exits.trailDistance);
    if (priceUsd <= trailStop) {
      const decision = { 
        kind: 'TRAIL', 
        pctToSell: 1,
        reason: `Price $${priceUsd.toFixed(6)} <= trail stop $${trailStop.toFixed(6)} (max seen: $${pos.maxSeenUsd.toFixed(6)}, entry: $${pos.avgCostUsd.toFixed(6)})`
      };
      console.log(`[exits] TRAIL decision for ${pos.pairId}: ${decision.reason}`);
      return decision;
    }
  }

  // Take profit bands (first unmet band)
  for (const band of exits.tpBands) {
    const hit = pos.hit?.has(band.gain) || false;
    if (!hit && gain >= band.gain) {
      const decision = { 
        kind: 'TP', 
        pctToSell: band.pct,
        reason: `Gain ${(gain * 100).toFixed(1)}% >= ${(band.gain * 100).toFixed(1)}% TP${exits.tpBands.indexOf(band) + 1}`
      };
      console.log(`[exits] TP decision for ${pos.pairId}: ${decision.reason}`);
      return decision;
    }
  }

  // Time stops
  for (const ts of exits.timeStops) {
    if (ageH >= ts.ageH) {
      const decision = { 
        kind: 'TIME', 
        pctToSell: ts.pct,
        reason: `Age ${ageH.toFixed(1)}h >= ${ts.ageH}h time stop`
      };
      console.log(`[exits] TIME decision for ${pos.pairId}: ${decision.reason}`);
      return decision;
    }
  }

  // Small position profit exit - sell entire position if small and profitable
  if (notional < 5 && gain > 0.01) { // $5 or less and >1% profit
    const decision = { 
      kind: 'SMALL_PROFIT', 
      pctToSell: 1,
      reason: `Small position $${notional.toFixed(2)} with ${(gain * 100).toFixed(1)}% profit - sell all`
    };
    console.log(`[exits] SMALL_PROFIT decision for ${pos.pairId}: ${decision.reason}`);
    return decision;
  }

  // LIQUIDITY TRAP PROTECTION - force close positions that are too small to sell
  if (notional < 2 && ageH >= 1) { // Positions under $2 and older than 1 hour
    const decision = { 
      kind: 'FORCE_CLOSE', 
      pctToSell: 1,
      reason: `Liquidity trap: $${notional.toFixed(2)} position too small to sell after ${ageH.toFixed(1)}h`
    };
    console.log(`[exits] FORCE_CLOSE decision for ${pos.pairId}: ${decision.reason}`);
    return decision;
  }

  // Force close stuck positions (low liquidity tokens that can't be sold normally)
  if (notional < 10 && ageH > 2) { // $10 or less and older than 2 hours
    const decision = { 
      kind: 'FORCE_CLOSE', 
      pctToSell: 1,
      reason: `Stuck position $${notional.toFixed(2)} for ${ageH.toFixed(1)}h - force close`
    };
    console.log(`[exits] FORCE_CLOSE decision for ${pos.pairId}: ${decision.reason}`);
    return decision;
  }

  // Position cap trim
  if (notional > exits.posCapPct * bankrollUsd) {
    // Special case for SOL - never trim below fee requirement
    if (pos.pairId === 'SOL/USDC') {
      const minSolForFees = 0.1; // Keep 0.1 SOL for fees (~$20)
      const currentSol = pos.baseQty;
      const minSolValue = minSolForFees * pos.lastSeenUsd;
      
      if (notional <= minSolValue) {
        // Position is already at minimum - don't trim
        console.log(`[exits] SOL ${pos.pairId}: Position $${notional.toFixed(2)} at minimum fee requirement, no trim needed`);
        return { kind: 'NONE' };
      }
      
      const target = Math.max(exits.trimToPct * bankrollUsd, minSolValue);
      const pct = Math.min(1, (notional - target) / notional);
      
      if (pct > 0) {
        return { 
          kind: 'TRIM', 
          pctToSell: pct,
          reason: `Position $${notional.toFixed(2)} > ${(exits.posCapPct * 100).toFixed(1)}% cap, trim to ${(target / bankrollUsd * 100).toFixed(1)}% (keeping ${minSolForFees} SOL for fees)`
        };
      }
      return { kind: 'NONE' };
    }
    
    // Regular trim for non-SOL assets
    const target = exits.trimToPct * bankrollUsd;
    const pct = Math.min(1, (notional - target) / notional);
    return { 
      kind: 'TRIM', 
      pctToSell: pct,
      reason: `Position $${notional.toFixed(2)} > ${(exits.posCapPct * 100).toFixed(1)}% cap, trim to ${(exits.trimToPct * 100).toFixed(1)}%`
    };
  }

  console.log(`[exits] No exit triggered for ${pos.pairId} - all conditions passed`);
  return { kind: 'NONE' };
}
