import { db } from "../db/drizzle";
import { positions, positionSnapshots, tradingPairs } from "../db/schema";
import { eq, and, sql } from "drizzle-orm";

// USDC mint address for Solana
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export interface PortfolioItem {
  symbol: string;
  asset?: {
    address: string; // base mint
    ticker: string; // symbol
  };
  amount: number;
  usdValue: number;
  entryPrice?: string;
  profitAndLoss?: string;        // Real P&L from Definitive API
  profitAndLossPercent?: string; // Real P&L % from Definitive API
}

/**
 * Get or create a position record for a portfolio item
 */
export async function getOrCreatePosition(
  item: PortfolioItem,
  chainId: string = "solana"
): Promise<{ id: number; openedAt: Date | null; entryPrice: string | null } | null> {
  try {
    // Handle case where asset might be undefined
    if (!item.asset || !item.asset.address) {
      console.warn(`[positions] Missing asset data for ${item.symbol}, skipping position creation`);
      return null;
    }
    
    const baseMint = item.asset.address;
    const quoteMint = USDC_MINT;
    
    // First, get the trading pair
    const pairRow = await db
      .select({ id: tradingPairs.id })
      .from(tradingPairs)
      .where(
        and(
          eq(tradingPairs.chain, chainId),
          eq(tradingPairs.baseAddress, baseMint),
          eq(tradingPairs.quoteAddress, quoteMint)
        )
      )
      .limit(1);
    
    if (pairRow.length === 0) {
      console.warn(`[positions] No trading pair found for ${item.symbol} (${baseMint})`);
      return null;
    }
    
    const pairId = pairRow[0].id;
    
    // Try to get existing position
    const existingPosition = await db
      .select()
      .from(positions)
      .where(
        and(
          eq(positions.pairId, pairId),
          eq(positions.baseMint, baseMint)
        )
      )
      .limit(1);
    
    if (existingPosition.length > 0) {
      const pos = existingPosition[0];
      return {
        id: pos.id,
        openedAt: pos.openedAt,
        entryPrice: pos.entryPrice
      };
    }
    
    // Create new position
    const currentPrice = item.usdValue / item.amount;
    const entryPrice = item.entryPrice || currentPrice.toString();
    
    const newPosition = await db
      .insert(positions)
      .values({
        pairId,
        symbol: item.symbol,
        baseMint,
        quoteMint,
        qty: item.amount.toString(),
        avgCostUsd: currentPrice.toString(),
        entryPrice,
        openedAt: new Date(), // Set opened_at on first creation
        status: "ACTIVE"
      })
      .returning({ id: positions.id, openedAt: positions.openedAt, entryPrice: positions.entryPrice });
    
    console.log(`[positions] Created new position for ${item.symbol}: id=${newPosition[0].id}, openedAt=${newPosition[0].openedAt}`);
    
    return {
      id: newPosition[0].id,
      openedAt: newPosition[0].openedAt,
      entryPrice: newPosition[0].entryPrice
    };
    
  } catch (error) {
    console.error(`[positions] Error getting/creating position for ${item.symbol}:`, error);
    return null;
  }
}

/**
 * Update position with new data from portfolio
 */
export async function updatePosition(
  positionId: number,
  item: PortfolioItem
): Promise<boolean> {
  try {
    const currentPrice = item.usdValue / item.amount;
    
    // Update position
    await db
      .update(positions)
      .set({
        qty: item.amount.toString(),
        avgCostUsd: currentPrice.toString(),
        lastUpdateAt: new Date()
      })
      .where(eq(positions.id, positionId));
    
    // Create snapshot for PnL tracking
    const position = await db
      .select({ entryPrice: positions.entryPrice })
      .from(positions)
      .where(eq(positions.id, positionId))
      .limit(1);
    
    if (position.length > 0 && position[0].entryPrice) {
      const entryPrice = parseFloat(position[0].entryPrice);
      const pnlUsd = (currentPrice - entryPrice) * item.amount;
      const pnlPct = entryPrice > 0 ? ((currentPrice / entryPrice - 1) * 100) : 0;
      
      await db.insert(positionSnapshots).values({
        positionId,
        qty: item.amount.toString(),
        priceUsd: currentPrice.toString(),
        valueUsd: item.usdValue.toString(),
        pnlUsd: pnlUsd.toString(),
        pnlPct: pnlPct.toString()
      });
    }
    
    return true;
  } catch (error) {
    console.error(`[positions] Error updating position ${positionId}:`, error);
    return false;
  }
}

/**
 * Get position age in milliseconds
 */
export async function getPositionAge(positionId: number): Promise<number> {
  try {
    const position = await db
      .select({ openedAt: positions.openedAt })
      .from(positions)
      .where(eq(positions.id, positionId))
      .limit(1);
    
    if (position.length === 0 || !position[0].openedAt) {
      return 0; // No position or no opened_at
    }
    
    const ageMs = Date.now() - position[0].openedAt.getTime();
    return Math.max(0, ageMs);
    
  } catch (error) {
    console.error(`[positions] Error getting position age for ${positionId}:`, error);
    return 0;
  }
}

/**
 * Get position entry price
 */
export async function getPositionEntryPrice(positionId: number): Promise<number | null> {
  try {
    const position = await db
      .select({ entryPrice: positions.entryPrice })
      .from(positions)
      .where(eq(positions.id, positionId))
      .limit(1);
    
    if (position.length === 0 || !position[0].entryPrice) {
      return null;
    }
    
    return parseFloat(position[0].entryPrice);
    
  } catch (error) {
    console.error(`[positions] Error getting entry price for ${positionId}:`, error);
    return null;
  }
}

/**
 * Sync all portfolio positions to database
 */
export async function syncPortfolioPositions(
  portfolioItems: PortfolioItem[]
): Promise<void> {
  console.log(`[positions] Syncing ${portfolioItems.length} portfolio positions`);
  
  for (const item of portfolioItems) {
    try {
      // Skip USDC - it's our base currency
      if (item.symbol === 'USDC') continue;
      
      // Get or create position
      const position = await getOrCreatePosition(item);
      if (!position) {
        console.warn(`[positions] Failed to get/create position for ${item.symbol}`);
        continue;
      }
      
      // Update position with current data
      await updatePosition(position.id, item);
      
    } catch (error) {
      console.error(`[positions] Error syncing position for ${item.symbol}:`, error);
    }
  }
  
  console.log(`[positions] Portfolio sync completed`);
}
