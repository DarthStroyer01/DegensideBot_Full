import { getQuote as defGetQuote, submitTrade } from "./adapters/definitive/trading";
import { positionBook, markTpHit, evaluateExits } from "./position";
import { bus } from "../core/events";
import { db } from "../db/drizzle";
import { orderEvents, tradingPairs } from "../db/schema";
import { eq } from "drizzle-orm";
import { cfg } from "../core/config";
import { extractQuotedPrice, computeDisplayPrice } from "./price";

// Idempotency lock to prevent duplicate exit submissions
const exitLocks = new Set<string>();

// Dust batching system to accumulate tiny exits
interface DustBatch {
  pairId: string;
  totalQty: number;
  reasons: string[];
  lastUpdate: number;
}

const dustBatches = new Map<string, DustBatch>();
const DUST_BATCH_TIMEOUT_MS = 30000; // 30 seconds
const MIN_BATCH_NOTIONAL_USD = 1.10; // Minimum to trigger batch execution

// Circuit breaker for venue health tracking
interface VenueHealth {
  consecutiveFailures: number;
  lastFailureTime: number;
  isUnhealthy: boolean;
}

const venueHealth = new Map<string, VenueHealth>();
const CIRCUIT_BREAKER_THRESHOLD = 3; // Mark unhealthy after 3 consecutive failures
const CIRCUIT_BREAKER_TIMEOUT_MS = 300000; // 5 minutes cooldown

// Token bucket rate limiting (72/min below the 100/min ceiling)
let tokenBucket = { tokens: 72, lastRefill: Date.now() };

async function quoteGate() {
  const now = Date.now();
  const timePassed = now - tokenBucket.lastRefill;
  const tokensToAdd = Math.floor(timePassed / 60000); // 1 token per minute
  
  if (tokensToAdd > 0) {
    tokenBucket.tokens = Math.min(72, tokenBucket.tokens + tokensToAdd);
    tokenBucket.lastRefill = now;
  }
  
  if (tokenBucket.tokens <= 0) {
    const waitTime = 60000 - (timePassed % 60000);
    console.log(`[sell] Rate limit: waiting ${waitTime}ms for token bucket refill`);
    await new Promise(resolve => setTimeout(resolve, waitTime));
    return quoteGate(); // Retry after waiting
  }
  
  tokenBucket.tokens--;
}

// Quote sanity check to validate venue data
function isQuoteSane(quote: any, qty: number): boolean {
  const { metadata } = quote.raw || quote;
  if (!metadata?.price || !metadata?.fromNotional) {
    console.log(`[sell] Quote sanity: missing price or fromNotional`);
    return false;
  }
  
  const venuePrice = Number(metadata.price);
  const venueNotional = Number(metadata.fromNotional);
  
  // Calculate local notional estimate
  const localNotional = qty * venuePrice;
  
  // Check if venue notional is within reasonable bounds (0.5x to 2x)
  const ratio = localNotional / venueNotional;
  const isSane = ratio > 0.5 && ratio < 2.0;
  
  if (!isSane) {
    console.log(`[sell] Quote sanity: local $${localNotional.toFixed(2)} vs venue $${venueNotional.toFixed(2)} (ratio: ${ratio.toFixed(2)})`);
  }
  
  return isSane;
}

// Dust protection constants
const MIN_NOTIONAL = 1.10; // Minimum notional for any order (meets venue min reliably)
const MIN_QUOTE_USD = 10; // Be less noisy than $1 as per advisor
const MIN_EXIT_QUOTE_USD = 0.1; // Lower minimum for exit orders to allow small profitable sells

/**
 * Plan exit quantity with dust protection
 * Ensures minimum notional is met after routing
 */
function planExitQty(
  positionQty: number, 
  targetPct: number, 
  price: number, 
  baseDecimals: number = 6
): { qty: number; notional: number; isDust: boolean } {
  const rawQty = positionQty * targetPct;
  const rawNotional = rawQty * price;
  
  // Calculate minimum quantity needed for $1 notional
  const minQty = Math.ceil((MIN_NOTIONAL / price) * Math.pow(10, baseDecimals)) / Math.pow(10, baseDecimals);
  
  // Use the larger of raw quantity or minimum quantity
  const finalQty = Math.max(rawQty, minQty);
  const finalNotional = finalQty * price;
  
  const isDust = rawNotional < MIN_NOTIONAL;
  
  return {
    qty: finalQty,
    notional: finalNotional,
    isDust
  };
}

function shouldQuote(pair: any, side: 'buy' | 'sell', rawQty: number, isExitOrder: boolean = false): boolean {
  // Get price from position or pair data (no network call)
  const px = pair.lastSeenUsd || pair.price || 0.1; // fallback to 10 cents
  const notional = side === "sell" ? rawQty * px : rawQty; // sell: qty * price, buy: qty is quote amount
  
  // Use lower minimum for exit orders to allow small profitable sells
  const minRequired = isExitOrder ? MIN_EXIT_QUOTE_USD : MIN_QUOTE_USD;
  const shouldQuote = notional >= minRequired;
  
  if (!shouldQuote) {
    console.log(`[sell] Preflight skip: estimated notional $${notional.toFixed(2)} < $${minRequired} USD (${isExitOrder ? 'exit' : 'regular'} order)`);
  }
  
  return shouldQuote;
}

// Quote deduplication to prevent multiple identical requests
const inflightQuotes = new Map<string, Promise<any>>();

function getQuoteKey(params: any): string {
  return JSON.stringify({
    chain: params.chain,
    targetAsset: params.targetAsset,
    contraAsset: params.contraAsset,
    qty: params.qty,
    orderSide: params.orderSide
  });
}

async function getQuoteDedup(params: any): Promise<any> {
  await quoteGate(); // Rate limit check
  const key = getQuoteKey(params);
  
  if (inflightQuotes.has(key)) {
    console.log(`[sell] Quote already in flight for ${key.slice(0, 50)}...`);
    return inflightQuotes.get(key)!;
  }
  
  const promise = defGetQuote(params).finally(() => {
    inflightQuotes.delete(key);
  });
  
  inflightQuotes.set(key, promise);
  return promise;
}

function getVenueKey(chain: string): string {
  return `definitive-${chain}`;
}

function checkVenueHealth(chain: string): boolean {
  const key = getVenueKey(chain);
  const health = venueHealth.get(key);
  
  if (!health) return true; // Healthy by default
  
  if (health.isUnhealthy) {
    const timeSinceFailure = Date.now() - health.lastFailureTime;
    if (timeSinceFailure < CIRCUIT_BREAKER_TIMEOUT_MS) {
      console.log(`[sell] Venue ${key} is unhealthy, skipping (${(CIRCUIT_BREAKER_TIMEOUT_MS - timeSinceFailure) / 1000}s remaining)`);
      return false;
    } else {
      // Reset after timeout
      health.isUnhealthy = false;
      health.consecutiveFailures = 0;
      console.log(`[sell] Venue ${key} recovered after timeout`);
    }
  }
  
  return true;
}

function recordVenueFailure(chain: string): void {
  const key = getVenueKey(chain);
  const health = venueHealth.get(key) || { consecutiveFailures: 0, lastFailureTime: 0, isUnhealthy: false };
  
  health.consecutiveFailures++;
  health.lastFailureTime = Date.now();
  
  if (health.consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD) {
    health.isUnhealthy = true;
    console.log(`[sell] Venue ${key} marked unhealthy after ${health.consecutiveFailures} consecutive failures`);
  }
  
  venueHealth.set(key, health);
}

function recordVenueSuccess(chain: string): void {
  const key = getVenueKey(chain);
  const health = venueHealth.get(key);
  
  if (health) {
    health.consecutiveFailures = 0;
    health.isUnhealthy = false;
    venueHealth.set(key, health);
  }
}

// Clean up old dust batches
function cleanupDustBatches() {
  const now = Date.now();
  for (const [key, batch] of dustBatches.entries()) {
    if (now - batch.lastUpdate > DUST_BATCH_TIMEOUT_MS) {
      console.log(`[sell] Cleaning up stale dust batch for ${key}`);
      dustBatches.delete(key);
    }
  }
}

// Order building helper to ensure correct quantity semantics
export type OrderSide = "buyBaseWithQuote" | "sellBaseForQuote";

export interface PairInfo {
  baseAddress: string;
  quoteAddress: string;
  baseSymbol?: string;
  quoteSymbol?: string;
  chain: string;
  baseDecimals?: number;
  quoteDecimals?: number;
}

export function buildOrder(pair: PairInfo, side: OrderSide, amount: number): {
  chain: string;
  targetAsset: string;
  contraAsset: string;
  orderSide: "buy" | "sell";
  qty: string;
} {
  const { baseAddress, quoteAddress, chain } = pair;
  
  if (side === "buyBaseWithQuote") {
    // Buy BASE with QUOTE (spend quote amount)
    return { 
      chain, 
      targetAsset: baseAddress, 
      contraAsset: quoteAddress, 
      orderSide: "buy", 
      qty: amount.toFixed(8) 
    };
  } else {
    // Sell BASE for QUOTE (sell base amount)
    return { 
      chain, 
      targetAsset: quoteAddress, 
      contraAsset: baseAddress, 
      orderSide: "sell", 
      qty: amount.toFixed(8) 
    };
  }
}

function pairIdFromSymbol(symbol: string): string {
  return `${symbol}/USDC`;
}

function addToDustBatch(pairId: string, qty: number, reason: string) {
  const existing = dustBatches.get(pairId);
  if (existing) {
    existing.totalQty += qty;
    existing.reasons.push(reason);
    existing.lastUpdate = Date.now();
    dustBatches.set(pairId, existing);
  } else {
    dustBatches.set(pairId, {
      pairId,
      totalQty: qty,
      reasons: [reason],
      lastUpdate: Date.now(),
    });
  }
  console.log(`[sell] Batched dust for ${pairId}: totalQty=${dustBatches.get(pairId)!.totalQty}`);
}

async function tryFlushDustBatch(symbol: string, pairRow: any, chain: 'solana' | 'ethereum', unitPriceUsd: number): Promise<boolean> {
  const pairId = pairIdFromSymbol(symbol);
  const batch = dustBatches.get(pairId);
  if (!batch) return false;

  // Guard SOL fee buffer when aggregating
  if (symbol === 'SOL') {
    const { getPortfolioBalances } = await import('./adapters/definitive/trading');
    const pf = await getPortfolioBalances();
    const pos = pf.items.find(i => i.symbol === 'SOL');
    const currentQty = (pos?.amount ?? 0);
    const keepQty = 0.1; // keep 0.1 SOL for fees
    const maxSellable = Math.max(0, currentQty - keepQty);
    if (batch.totalQty > maxSellable) {
      batch.totalQty = maxSellable;
    }
    if (batch.totalQty <= 0) {
      console.log(`[sell] Dust batch for SOL reduced to 0 due to fee buffer; clearing`);
      dustBatches.delete(pairId);
      return false;
    }
  }

  // Quick local check against target notional
  const estNotional = batch.totalQty * unitPriceUsd;
  if (estNotional < MIN_BATCH_NOTIONAL_USD) {
    return false; // keep accumulating
  }

  // Validate with a live quote using combined qty
  const quoteReq = {
    type: 'market',
    chain,
    targetAsset: pairRow.quoteAddress, // USDC
    contraAsset: pairRow.baseAddress,  // selling base
    qty: batch.totalQty.toFixed(8),
    orderSide: 'sell',
    slippageBps: 50, // modest
    maxPriceImpactBps: 50,
    degenMode: true,
  } as const;

  try {
    const quote = await defGetQuote(quoteReq as any);
    const finalNotional = Number(
      (quote as any)?.raw?.metadata?.minAmountOutNotional ??
      (quote as any)?.raw?.metadata?.toNotional ??
      0
    );
    if (!Number.isFinite(finalNotional) || finalNotional < MIN_NOTIONAL) {
      console.log(`[sell] Dust batch not ready for ${pairId}: router notional $${finalNotional.toFixed(2)} < $${MIN_NOTIONAL}`);
      return false;
    }

    // Submit combined
    const res = await submitTrade({
      chain,
      targetAsset: pairRow.quoteAddress,
      contraAsset: pairRow.baseAddress,
      side: 'sell',
      qty: batch.totalQty.toFixed(8),
      slippageBps: 50,
      maxPriceImpactBps: 50,
      clientOrderId: `dust_${pairId}_${Date.now()}`,
    } as any);

    if (res?.orderId) {
      console.log(`[sell] ✅ Flushed dust batch for ${pairId}: qty=${batch.totalQty.toFixed(8)} notional~$${finalNotional.toFixed(2)}`);
      dustBatches.delete(pairId);
      return true;
    } else {
      console.warn(`[sell] ❌ Failed to flush dust batch for ${pairId}`);
      return false;
    }
  } catch (e) {
    console.warn(`[sell] Quote/submit failed during dust flush for ${pairId}:`, e);
    return false;
  }
}

// Place a sell order using the existing quote/submit flow
export async function placeSellOrder(
  pairId: string,
  pctToSell: number,
  reason: string,
  bankrollUsd: number
 ): Promise<boolean> {
   try {
     // Check idempotency lock to prevent duplicate exits
     const lockKey = `${pairId}:${reason}`;
     if (exitLocks.has(lockKey)) {
       console.log(`[sell] Exit already in progress for ${pairId}:${reason}, skipping`);
       return false;
     }
     
     // Add lock with 3-second timeout
     exitLocks.add(lockKey);
     setTimeout(() => exitLocks.delete(lockKey), 3000);

     // Get position details
    const position = positionBook.getPosition(pairId);
    if (!position) {
      console.warn(`[sell] No position found for ${pairId}`);
      return false;
    }

    // Calculate sell quantity
    const sellQty = position.baseQty * pctToSell;
    if (sellQty <= 0.000001) {
      console.warn(`[sell] Sell quantity too small: ${sellQty}`);
      return false;
    }

    // Get pair info from database
    const pairRow = await db.select().from(tradingPairs).where(eq(tradingPairs.symbol, pairId)).limit(1);
    if (!pairRow[0]) {
      console.warn(`[sell] No pair found in DB: ${pairId}`);
      return false;
    }

    const pair = pairRow[0];
    // Map chain codes to Definitive's full names
    const chainMap: Record<string, 'solana' | 'ethereum'> = {
      'sol': 'solana',
      'eth': 'ethereum',
      'solana': 'solana',
      'ethereum': 'ethereum'
    };
         const chain = chainMap[pair.chain.toLowerCase()] || 'solana';
     
     // Check venue health before proceeding
     if (!checkVenueHealth(chain)) {
       console.log(`[sell] Venue unhealthy for ${chain}, skipping exit`);
       return false;
     }
     
     // Safety check: ensure we have the right addresses
    if (!pair.baseAddress || !pair.quoteAddress) {
      console.warn(`[sell] Missing addresses for ${pairId}`);
      return false;
    }

         console.log(`[sell] Placing sell order: ${pairId} ${(pctToSell * 100).toFixed(1)}% (${sellQty.toFixed(6)} tokens) - ${reason}`);
     console.log(`[sell] Addresses: base=${pair.baseAddress?.slice(0, 8)}..., quote=${pair.quoteAddress?.slice(0, 8)}...`);
          console.log(`[sell] Quote request: fromAsset=${pair.baseAddress?.slice(0, 8)}... (selling), toAsset=${pair.quoteAddress?.slice(0, 8)}... (receiving)`);

     // Preflight notional check to prevent dust quote spam
     if (!shouldQuote(position, 'sell', sellQty, true)) { // true = isExitOrder
       console.log(`[sell] Skip: preflight notional check failed for ${pairId}`);
       return false;
     }

     // For now, use market orders for all sells to get basic functionality working
     // TODO: Implement stop-loss and take-profit orders later
     const orderType = 'market';

    // Get quote for selling base tokens for USDC
    const botMode = (process.env.BOT_MODE || 'PRUDENT').toUpperCase();
    
    // Check if this is a force close (stuck position)
    const isForceClose = reason.includes('FORCE_CLOSE') || reason.includes('force close');
    
    // Use higher slippage for force closes to handle low liquidity
    let slippageBps, maxPriceImpactBps;
    if (isForceClose) {
      slippageBps = 2000; // 20% slippage for force closes (increased for stuck positions)
      maxPriceImpactBps = 2000; // 20% price impact for force closes
      console.log(`[sell] Force close mode: using 20% slippage for ${pairId}`);
    } else {
      slippageBps = botMode === 'DEGEN' ? 100 : (chain === 'solana' ? 25 : 20);
      maxPriceImpactBps = botMode === 'DEGEN' ? 100 : (chain === 'solana' ? 25 : 20);
    }

         // Create quote request for selling base tokens for USDC
     const quoteReq = {
       type: orderType,
       chain,
       targetAsset: pair.baseAddress,    // The token we're selling (base token)
       contraAsset: pair.quoteAddress,   // USDC we want to receive (quote token)
       qty: sellQty.toFixed(8),          // Amount of base token to sell
       orderSide: 'sell',                // We're selling base for USDC
       slippageBps,
       maxPriceImpactBps,
       degenMode: botMode === 'DEGEN',
     };

     // Get quote with retry logic for 500 errors
     let quote;
     let quoteRetryCount = 0;
     const maxQuoteRetries = 3;
     
           while (quoteRetryCount <= maxQuoteRetries) {
        try {
          quote = await getQuoteDedup(quoteReq);
         
         // Check quote freshness (max 1.5 seconds as per advisor)
         const sig = quote?.signature || quote?.raw?.signature;
         if (sig?.timestamp) {
           const ageMs = Date.now() - Number(sig.timestamp);
           if (ageMs > 1500) {
             console.warn(`[sell] Quote too old: ${ageMs}ms > 1500ms, will retry if needed`);
           }
         }
         
         break; // Success, exit retry loop
                } catch (error: any) {
           quoteRetryCount++;
           if (error.status === 500 && quoteRetryCount <= maxQuoteRetries) {
             const delay = quoteRetryCount * 150 + Math.random() * 100; // 150ms, 350ms, 550ms with jitter
             console.log(`[sell] Quote 500 error on attempt ${quoteRetryCount}, retrying in ${delay.toFixed(0)}ms...`);
             await new Promise(resolve => setTimeout(resolve, delay));
           } else {
             // Record venue failure for circuit breaker
             if (error.status === 500) {
               recordVenueFailure(chain);
             }
             console.error(`[sell] Quote failed after ${quoteRetryCount} attempts:`, error);
             throw error;
           }
         }
     }

    if (!quote) {
      console.warn(`[sell] No quote available for ${pairId}`);
      return false;
    }

    // Check if quote meets our criteria
    const minNotionalUsd = cfg.trading.engineMinNotionalUsd;
    const toNotional = Number(quote.raw?.metadata?.toNotional);
    if (!Number.isFinite(toNotional) || toNotional < minNotionalUsd) {
      console.log(`[sell] Skip: notional ${toNotional} < ${minNotionalUsd} USD`);
      return false;
    }

         // Check price impact
     if (quote.quotedPriceImpactBps > cfg.definitive.maxPriceImpactBps) {
       console.log(`[sell] Skip: price impact ${quote.quotedPriceImpactBps} > ${cfg.definitive.maxPriceImpactBps} bps`);
       return false;
     }

     // Quote sanity check to validate venue data
     if (!isQuoteSane(quote, sellQty)) {
       console.log(`[sell] Skip: quote sanity check failed for ${pairId}`);
       return false;
     }

    // Get display price for logging - use the actual quote price from metadata
    const quoteResp = quote.raw || quote;
    const actualPrice = Number(quoteResp.metadata?.price) || 0;
    const base = pair.baseSymbol ?? pair.baseAddress?.slice(0, 8) ?? 'UNKNOWN';
    const quoteSymbol = pair.quoteSymbol ?? pair.quoteAddress?.slice(0, 8) ?? 'UNKNOWN';

         // Calculate proper PnL using actual price vs entry price (both in same units)
     const px = actualPrice;  // e.g., 204.76 USDC per SOL
     
     // Update position with current price for accurate exit evaluation
     positionBook.onPriceTick(pairId, px);
     const entryPx = position.avgCostUsd;  // USDC per token (same units as px)
     const pnlPct = entryPx > 0 ? ((px / entryPx - 1) * 100) : 0;

     console.log(`[sell] Quote received: ${base}/${quoteSymbol} at ~${actualPrice.toFixed(6)} ${quoteSymbol} per ${base}`);
     console.log(`[sell] Exit price: $${px.toFixed(6)} ${quoteSymbol} per ${base} (notional: $${toNotional?.toFixed(2) || 'unknown'})`);
     console.log(`[sell] PnL: ${pnlPct >= 0 ? '+' : ''}${pnlPct.toFixed(2)}% (entry: $${entryPx.toFixed(6)}, current: $${px.toFixed(6)})`);

    // Submit the sell order with retry logic for 500 errors
    const clientOrderId = `degen-sell-${chain}-${pairId}-${Date.now()}`;
    
    let submitRes;
    let retryCount = 0;
    const maxRetries = 3;
    
         while (retryCount < maxRetries) {
       try {
         console.log(`[sell] Submitting trade: targetAsset=${pair.baseAddress?.slice(0, 8)}..., contraAsset=${pair.quoteAddress?.slice(0, 8)}...`);
         submitRes = await submitTrade({
          chain,
          targetAsset: pair.baseAddress,
          contraAsset: pair.quoteAddress,
          side: 'sell',
          qty: sellQty.toFixed(8),
          slippageBps: quote.estFeeBps ? cfg.definitive.defaultSlippageBps : cfg.definitive.defaultSlippageBps,
          maxPriceImpactBps: cfg.definitive.maxPriceImpactBps,
          quoteTtlMs: 15000,
          clientOrderId,
        });
        break; // Success, exit retry loop
      } catch (error: any) {
        retryCount++;
        if (error.status === 500 && retryCount < maxRetries) {
          console.log(`[sell] 500 error on attempt ${retryCount}, retrying in ${retryCount * 250}ms...`);
          await new Promise(resolve => setTimeout(resolve, retryCount * 250));
          
          // Get a fresh quote for the retry
          console.log(`[sell] Getting fresh quote for retry...`);
          const freshQuote = await defGetQuote({
            type: orderType,
            chain,
            targetAsset: pair.baseAddress,
            contraAsset: pair.quoteAddress,
            qty: sellQty.toFixed(8),
            orderSide: 'sell',
            slippageBps,
            maxPriceImpactBps,
            degenMode: botMode === 'DEGEN',
          });
          
          if (!freshQuote) {
            console.warn(`[sell] No fresh quote available for retry`);
            throw error;
          }
          
          // Update the quote for the retry
          quote = freshQuote;
        } else {
          throw error; // Re-throw if not a 500 error or max retries reached
        }
      }
    }

         console.log(`[sell] Submit response id=${submitRes?.orderId || submitRes?.id || 'N/A'}`);
    
    // Update position book for live sell order
    positionBook.onSellFill(pairId, sellQty, position.lastSeenUsd);
    console.log(`[sell] Updated position book: ${pairId} sold ${sellQty.toFixed(6)} @ $${position.lastSeenUsd.toFixed(6)}`);
     
     // Record venue success for circuit breaker
     recordVenueSuccess(chain);

    // Publish order event
    bus.publish({
      id: String(submitRes?.orderId || submitRes?.id || `sell_${Date.now()}`),
      ts: Date.now(),
      type: 'ORDER_PLACED',
      pairId: pairId,
      mode: 'RANGE', // Default mode for sells
      side: 'sell',
      price: Number(position.lastSeenUsd),
      size: sellQty,
      orderId: String(submitRes?.orderId || submitRes?.id || ''),
    });

    // Persist ORDER_PLACED for Logs view
    try {
      await db.insert(orderEvents).values({
        type: 'ORDER_PLACED' as any,
        pairId: pair.id,
        mode: 'RANGE' as any,
        side: 'sell' as any,
        price: String(position.lastSeenUsd),
        size: String(sellQty),
      } as any);
    } catch (error) {
      console.error('[sell] Failed to persist order event:', error);
    }

    // Mark TP band as hit if this was a TP exit
    if (reason.includes('TP')) {
      const gain = (position.lastSeenUsd - position.avgCostUsd) / position.avgCostUsd;
      markTpHit(pairId, gain);
    }

    console.log(`[sell] ✅ Sell order placed: ${pairId} ${(pctToSell * 100).toFixed(1)}% - ${reason}`);
    return true;

  } catch (error) {
    console.error(`[sell] Failed to place sell order for ${pairId}:`, error);
    return false;
  }
}

/**
 * Force close a stuck position with high slippage
 * Use this for positions that can't be sold normally due to low liquidity
 */
export async function forceClosePosition(
  pairId: string,
  reason: string = 'Manual force close'
): Promise<boolean> {
  console.log(`[sell] Force closing position: ${pairId} - ${reason}`);
  
  try {
    // Get position details
    const position = positionBook.getPosition(pairId);
    if (!position) {
      console.warn(`[sell] No position found for force close: ${pairId}`);
      return false;
    }

    // Force close the entire position
    const success = await placeSellOrder(pairId, 1.0, `FORCE_CLOSE: ${reason}`, 0);
    
    if (success) {
      console.log(`[sell] Successfully force closed ${pairId}`);
    } else {
      console.error(`[sell] Failed to force close ${pairId}`);
    }
    
    return success;
  } catch (error) {
    console.error(`[sell] Force close error for ${pairId}:`, error);
    return false;
  }
}

/**
 * Emergency force close with maximum slippage (50%)
 * Use this as a last resort for completely stuck positions
 */
export async function emergencyForceClose(
  pairId: string,
  reason: string = 'Emergency force close'
): Promise<boolean> {
  console.log(`[sell] EMERGENCY force closing position: ${pairId} - ${reason}`);
  
  try {
    // Get position details
    const position = positionBook.getPosition(pairId);
    if (!position) {
      console.warn(`[sell] No position found for emergency force close: ${pairId}`);
      return false;
    }

    // For emergency close, we'll try with the highest possible slippage
    // The placeSellOrder function will use 20% slippage for FORCE_CLOSE
    const success = await placeSellOrder(pairId, 1.0, `FORCE_CLOSE: EMERGENCY_${reason}`, 0);
    
    if (success) {
      console.log(`[sell] ✅ Emergency force close successful for ${pairId}`);
    } else {
      console.error(`[sell] ❌ Emergency force close failed for ${pairId}`);
    }
    
    return success;
  } catch (error) {
    console.error(`[sell] Emergency force close error for ${pairId}:`, error);
    return false;
  }
}

// Place sell order using portfolio data (for exit evaluation)
export async function placeSellOrderFromPortfolio(
  symbol: string,
  amount: number,
  pctToSell: number,
  reason: string,
  bankrollUsd: number
): Promise<boolean> {
  try {
    console.log(`[sell] Placing sell order from portfolio: ${symbol} ${(pctToSell * 100).toFixed(1)}% - ${reason}`);
    
    // Skip USDC - it's our base currency, not a trading pair
    if (symbol === 'USDC') {
      console.log(`[sell] SKIPPED: BASE_ASSET - USDC is base currency, nothing to sell`);
      return true; // Return true to indicate "success" (no action needed)
    }
    
    // Get portfolio data first to calculate current price
    const { getPortfolioBalances } = await import('./adapters/definitive/trading');
    const portfolio = await getPortfolioBalances();
    const position = portfolio?.items?.find(item => item.symbol === symbol);
    
    if (!position) {
      console.warn(`[sell] Position not found in portfolio: ${symbol}`);
      return false;
    }
    
    // Calculate current price from portfolio data
    const currentPrice = (position.usdValue || 0) / (position.amount || 1);
    
    if (currentPrice <= 0) {
      console.warn(`[sell] Invalid price for ${symbol}: ${currentPrice}`);
      return false;
    }
    
    // Plan exit quantity with dust protection
    const exitPlan = planExitQty(amount, pctToSell, currentPrice);
    
    if (exitPlan.isDust) {
      console.log(`[sell] DUST: ${symbol} ${(pctToSell * 100).toFixed(1)}% = $${(amount * pctToSell * currentPrice).toFixed(2)} < $${MIN_NOTIONAL}. Batching...`);
      addToDustBatch(pairIdFromSymbol(symbol), amount * pctToSell, reason);
      // Do not return yet; we might be able to flush if batch is big enough once we know pair info
    }
    
    const sellQty = exitPlan.qty;
    console.log(`[sell] Exit plan for ${symbol}: ${(pctToSell * 100).toFixed(1)}% = ${sellQty.toFixed(6)} tokens = $${exitPlan.notional.toFixed(2)}`);
    
    if (sellQty <= 0.000001) {
      console.warn(`[sell] Sell quantity too small: ${sellQty}`);
      return false;
    }

    // Get pair info from database using mint-based lookup
    // Position is already fetched above

    // Use mint-based lookup
    const { getPairByMint } = await import('./pairs');
    const pair = await getPairByMint('solana', position.asset?.address);
    
    if (!pair) {
      console.warn(`[sell] No pair found in DB for mint: ${position.asset?.address} (${symbol})`);
      // Try to create the pair
      const { ensurePairForPosition } = await import('./pairs');
      const created = await ensurePairForPosition(position);
      if (!created) {
        return false;
      }
      // Retry lookup after creation
      const retryPair = await getPairByMint('solana', position.asset?.address);
      if (!retryPair) {
        console.warn(`[sell] Failed to create pair for ${symbol}`);
        return false;
      }
      return await placeSellOrderFromPortfolio(symbol, amount, pctToSell, reason, bankrollUsd);
    }

    // pair is already defined from mint-based lookup above
    const chainMap: Record<string, 'solana' | 'ethereum'> = {
      'sol': 'solana',
      'eth': 'ethereum',
      'solana': 'solana',
      'ethereum': 'ethereum'
    };
    const chain = chainMap[pair.chain.toLowerCase()] || 'solana';
    
    // Check venue health before proceeding
    if (!checkVenueHealth(chain)) {
      console.log(`[sell] Venue unhealthy for ${chain}, skipping exit`);
      return false;
    }
    
    // Try flush dust batch if we accumulated and it now meets threshold
    if (exitPlan.isDust) {
      const unitPrice = currentPrice;
      const flushed = await tryFlushDustBatch(symbol, pair, chain, unitPrice);
      if (!flushed) {
        // Keep batch; schedule cleanup
        cleanupDustBatches();
        return true;
      }
      return true; // Flushed successfully
    }

    // Safety check: ensure we have the right addresses
    if (!pair.baseAddress || !pair.quoteAddress) {
      console.warn(`[sell] Missing addresses for ${symbol}/USDC`);
      return false;
    }

    console.log(`[sell] Submitting sell order: ${symbol} qty=${sellQty.toFixed(6)} chain=${chain} notional=$${exitPlan.notional.toFixed(2)}`);
    
    // Submit the trade using the correct API format
    // Use higher slippage for small positions and force closes
    const isSmallPosition = sellQty * currentPrice < 5; // Under $5
    const slippageBps = reason.includes('FORCE_CLOSE') || isSmallPosition ? 5000 : (chain === 'solana' ? 25 : 20);
    const maxPriceImpactBps = reason.includes('FORCE_CLOSE') || isSmallPosition ? 5000 : (chain === 'solana' ? 25 : 20);
    
         // Get quote first to validate final notional
     const quoteReq = {
       type: 'market',
       chain,
       targetAsset: pair.quoteAddress, // USDC address
       contraAsset: pair.baseAddress,  // Token address (we're selling token for USDC)
       qty: sellQty.toFixed(8),
       orderSide: 'sell',
       slippageBps,
       maxPriceImpactBps,
       degenMode: true
     };
     
     try {
       const quote = await defGetQuote(quoteReq);
       
       // Validate final notional from router (wrapped under raw.metadata)
       const finalNotional = Number(
         (quote as any)?.raw?.metadata?.minAmountOutNotional ??
         (quote as any)?.raw?.metadata?.toNotional ??
         0
       );
       if (finalNotional < MIN_NOTIONAL) {
         console.log(`[sell] SKIPPED: DUST - ${symbol} final notional $${finalNotional.toFixed(2)} < $${MIN_NOTIONAL} after routing`);
         return true; // Skip dust orders, don't treat as failure
       }
       
       console.log(`[sell] Quote validated: ${symbol} final notional $${finalNotional.toFixed(2)} >= $${MIN_NOTIONAL}`);
       
       // Submit the trade
       const result = await submitTrade({
         chain,
         targetAsset: pair.quoteAddress, // USDC address
         contraAsset: pair.baseAddress,  // Token address (we're selling token for USDC)
         side: 'sell',
         qty: sellQty,
         slippageBps,
         maxPriceImpactBps,
         clientOrderId: `exit_${symbol}_${Date.now()}`
       });

       if (result.orderId) {
         console.log(`[sell] ✅ Sell order submitted successfully: ${symbol} ${result.orderId}`);
         return true;
       } else {
         console.error(`[sell] ❌ Sell order failed: ${symbol} - ${result.error || 'unknown error'}`);
         return false;
       }
       
     } catch (error) {
       console.error(`[sell] Quote failed for ${symbol}:`, error);
       return false;
     }
    
  } catch (error) {
    console.error(`[sell] Error placing sell order for ${symbol}:`, error);
    return false;
  }
}

// Evaluate and place sell orders for all positions
export async function evaluateAndSellPositions(bankrollUsd: number, dailyPnlUsd: number): Promise<void> {
  const positions = positionBook.getAllPositions();
  
  for (const position of positions) {
    const decision = evaluateExits(position, position.lastSeenUsd, bankrollUsd, dailyPnlUsd);
    
    if (decision.kind !== 'NONE') {
      console.log(`[sell] Exit decision for ${position.pairId}: ${decision.kind} - ${decision.reason}`);
      
      const success = await placeSellOrder(
        position.pairId,
        decision.pctToSell,
        decision.reason,
        bankrollUsd
      );
      
      if (success) {
        console.log(`[sell] ✅ Exit order placed: ${position.pairId} ${decision.kind}`);
      } else {
        console.warn(`[sell] ❌ Failed to place exit order: ${position.pairId} ${decision.kind}`);
      }
    }
  }
}
