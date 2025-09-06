import seedrandom from "seedrandom";
import type { OrderEvent, PairMetrics } from "../shared/types";
import { bus } from "../core/events";
import { positionBook } from "./position";

const rng = seedrandom("degenside-paper");

export function maybeFill(pair: PairMetrics): OrderEvent | undefined {
  const p = 0.3 + rng() * 0.4; // [0.3..0.7]
  if (rng() > p) return undefined;
  // Target a small notional sized trade to keep paper fees realistic
  const targetUsd = 5 + rng() * 20; // $5 - $25
  const unitPrice = Math.max(0.00000001, pair.price || 1);
  const size = Math.max(1, Math.round(targetUsd / unitPrice));
  const pnl = (rng() - 0.5) * 2; // +/- $1
  const feeBps = pair.chain === 'ETH' ? 15 : 8;

  // Edge gating: require net edge after fees to be positive
  const estSlip = Math.max(1, Math.round((pair.estSlippageBps as number) || 8));
  const grossEdgeBps = Math.max(0, Math.round((pair.projectedNetEdgeBps as number) || 0));
  const netEdgeBps = grossEdgeBps - feeBps - estSlip;
  if (netEdgeBps < 8) {
    // not enough edge to overcome fees + slippage → skip this simulated trade
    return undefined;
  }
  const evt: OrderEvent = {
    id: `${Date.now()}_${Math.floor(rng() * 1e6)}`,
    ts: Date.now(),
    type: 'FILL',
    pairId: pair.pairId,
    mode: pair.mode,
    side: rng() > 0.5 ? 'buy' : 'sell',
    price: pair.price,
    size,
    pnlAfterFees: pnl,
    feeBps,
  };
  bus.publish(evt);
  return evt;
}

export async function submitOrder({ pairId, side, notionalUsd }: { 
  pairId: string; 
  side: 'buy' | 'sell'; 
  notionalUsd: number; 
}) {
  console.log(`[paper] submitOrder: ${pairId} ${side} $${notionalUsd}`);
  
  // Get pair info from database
  const { db } = await import('../db/drizzle');
  const { tradingPairs } = await import('../db/schema');
  const { eq } = await import('drizzle-orm');
  
  const pair = await db.select().from(tradingPairs).where(eq(tradingPairs.symbol, pairId)).limit(1);
  
  if (!pair[0]) {
    throw new Error(`No pair found for ${pairId}`);
  }
  
  // Get actual price from pair - no fallback
  const px = pair[0].price ? Number(pair[0].price) : (() => { throw new Error(`No price available for ${pairId}`); })();
  const qty = notionalUsd / px;
  
  // Insert order record
  const { orderEvents } = await import('../db/schema');
  const order = await db.insert(orderEvents).values({
    pairId: pair[0].id, // Use the numeric ID, not the symbol string
    type: 'FILL',
    mode: 'PAPER', // Add the required mode field
    side,
    price: String(px),
    size: String(qty),
    notionalUsd: String(notionalUsd),
    feeBps: side === 'buy' ? 8 : 8, // Simple fee
    pnlAfterFees: '0', // Paper trading starts at 0 PnL
    ts: new Date(),
  }).returning();
  
    console.log(`[paper] filled: ${pairId} ${side} @ $${px} qty=${qty} orderId=${order[0]?.id}`);

  // Update position book on fill
  if (side === 'buy') {
    positionBook.onBuyFill(pairId, qty, px, notionalUsd);
  } else {
    positionBook.onSellFill(pairId, qty, px);
  }

  return order[0];
}


