import { db } from "../db/drizzle";
import { tradingPairs } from "../db/schema";
import { eq, and } from "drizzle-orm";

// USDC mint address for Solana
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export interface Position {
  symbol: string;
  asset: {
    address: string; // base mint
    ticker: string; // symbol
  };
  balance: number;
  notional: number;
}

/**
 * Ensure a trading pair exists for a given position
 * Uses mint-based resolution: (chainId, baseMint, quoteMint)
 */
export async function ensurePairForPosition(
  position: Position,
  chainId: string = "solana"
): Promise<boolean> {
  try {
    const baseMint = position.asset.address;
    const quoteMint = USDC_MINT; // Default to USDC
    const symbolBase = position.asset.ticker;
    const symbolQuote = "USDC";

    // Check if pair already exists by mint
    const existingPair = await db
      .select()
      .from(tradingPairs)
      .where(
        and(
          eq(tradingPairs.chain, chainId),
          eq(tradingPairs.baseAddress, baseMint),
          eq(tradingPairs.quoteAddress, quoteMint)
        )
      )
      .limit(1);

    if (existingPair.length > 0) {
      console.log(`[pairs] Pair exists for ${symbolBase}/USDC: ${baseMint}/${quoteMint}`);
      return true;
    }

    // Create new pair with mint-based resolution (avoid ON CONFLICT due to missing DB constraint in some envs)
    try {
      await db.insert(tradingPairs).values({
        symbol: `${symbolBase}/USDC`,
        chain: chainId,
        baseAddress: baseMint,
        quoteAddress: quoteMint,
        symbolBase: symbolBase,
        symbolQuote: symbolQuote,
        liquidityUsd: "100000", // Default value
        depth2pctUsd: "40000", // Default value
        spreadBps: 80,
        atrPct: 0.02,
        vol24hUsd: "10000", // Default value
        tokenAgeDays: 0,
        status: "OK",
        lastSeenTs: new Date()
      });
    } catch (e: any) {
      // If duplicate due to race, treat as success
      if (e?.code === '23505') {
        console.log(`[pairs] Duplicate detected for ${symbolBase}/USDC, treating as existing`);
      } else {
        throw e;
      }
    }

    console.log(`[pairs] ✅ Created pair for ${symbolBase}/USDC: ${baseMint}/${quoteMint}`);
    return true;

  } catch (error) {
    console.error(`[pairs] ❌ Failed to ensure pair for ${position.symbol}:`, error);
    return false;
  }
}

/**
 * Get pair by mint addresses (primary lookup method)
 */
export async function getPairByMint(
  chainId: string,
  baseMint: string,
  quoteMint: string = USDC_MINT
) {
  const pair = await db
    .select()
    .from(tradingPairs)
    .where(
      and(
        eq(tradingPairs.chain, chainId),
        eq(tradingPairs.baseAddress, baseMint),
        eq(tradingPairs.quoteAddress, quoteMint)
      )
    )
    .limit(1);

  return pair[0] || null;
}

/**
 * Backfill missing pairs for all current positions
 */
export async function backfillMissingPairs(positions: Position[]): Promise<number> {
  console.log(`[pairs] Backfilling pairs for ${positions.length} positions...`);
  
  let created = 0;
  for (const position of positions) {
    if (await ensurePairForPosition(position)) {
      created++;
    }
  }
  
  console.log(`[pairs] ✅ Backfill complete: ${created} pairs created`);
  return created;
}
