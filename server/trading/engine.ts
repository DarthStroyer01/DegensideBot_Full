import type { PairMetrics } from "../shared/types";
import { maybeFill } from "./paper";
import { bus } from "../core/events";
import { db } from "../db/drizzle";
import { orderEvents, tradingPairs } from "../db/schema";
import { cfg } from "../core/config";
import { eq } from "drizzle-orm";
import { getQuote as jupQuote } from "./adapters/solanaJupiter";
import { getQuoteEvm } from "./adapters/evmAggregator";
import { getQuote as defGetQuote, submitOrder as defSubmit, cancelOrder as defCancel, submitTrade } from "./adapters/definitive/trading";
import { buildOrder } from "./sell";
import { getPortfolioBalances } from "./adapters/definitive/trading";
import { extractQuotedPrice, computeDisplayPrice } from "./price";
import { botState } from "../core/state";
import { getQueueStats } from "./adapters/definitive/http";
import { riskManager } from "./risk";
import { positionBook } from "./position";
import { bankrollManager } from "./bankroll";
import { recoveryManager, withRecovery } from "./recovery";

// Pre-filtering to skip obvious duds before quoting
const MIN_LIQ_USD = 50_000;            // lowered for testing
const MAX_AGE_S = 86400;               // last trade within 24 hours (temporarily increased)
const MIN_NOTIONAL = 10;               // skip $1.10 test orders

// Trend analysis function
function analyzeTrend(token: any): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  
  const priceChange = Number(token.v24hChangePercent || 0);
  const volume = Number(token.vol24hUsd || 0);
  const liquidity = Number(token.liquidityUsd || 0);
  const marketCap = Number(token.mc || 0);
  
  // Price momentum analysis
  if (priceChange > 20) {
    score += 3;
    reasons.push(`Strong pump: +${priceChange.toFixed(1)}%`);
  } else if (priceChange > 10) {
    score += 2;
    reasons.push(`Good momentum: +${priceChange.toFixed(1)}%`);
  } else if (priceChange > 5) {
    score += 1;
    reasons.push(`Slight uptrend: +${priceChange.toFixed(1)}%`);
  } else if (priceChange < -10) {
    score -= 2;
    reasons.push(`Downtrend: ${priceChange.toFixed(1)}%`);
  } else if (priceChange < -5) {
    score -= 1;
    reasons.push(`Weak: ${priceChange.toFixed(1)}%`);
  }
  
  // Volume analysis
  if (volume > 1000000) {
    score += 2;
    reasons.push(`High volume: $${(volume/1000000).toFixed(1)}M`);
  } else if (volume > 100000) {
    score += 1;
    reasons.push(`Good volume: $${(volume/1000).toFixed(0)}K`);
  }
  
  // Liquidity analysis
  if (liquidity > 1000000) {
    score += 1;
    reasons.push(`High liquidity: $${(liquidity/1000000).toFixed(1)}M`);
  }
  
  // Market cap analysis
  if (marketCap > 10000000) {
    score += 1;
    reasons.push(`Established: $${(marketCap/1000000).toFixed(1)}M MC`);
  }
  
  return { score, reasons };
}

function shouldQuote(token: any, notionalUsd: number) {
  if (notionalUsd < MIN_NOTIONAL) return { skip: "SMALL_NOTIONAL" };
  if ((token.liquidityUsd ?? 0) < MIN_LIQ_USD) return { skip: "LOW_LIQ" };
  
  // Use lastSeenTs instead of lastTradeUnixTime for freshness check
  const lastSeen = token.lastSeenTs ? new Date(token.lastSeenTs).getTime() : Date.now();
  const age = Math.max(0, (Date.now() - lastSeen) / 1000);
  if (age > MAX_AGE_S) return { skip: "STALE_BOOK" };
  
  // Trend analysis check
  const trend = analyzeTrend(token);
  if (trend.score < -1) {
    console.log(`[engine] Skip ${token.symbol}: BAD_TREND (score: ${trend.score}, reasons: ${trend.reasons.join(', ')})`);
    return { skip: "BAD_TREND" };
  }
  
  return { ok: true };
}

export async function tickEngine(pair: PairMetrics): Promise<void> {
  if (process.env.BOT_PAUSED === 'true') {
    return;
  }
  
  // Check recovery mode
  if (recoveryManager.isInRecoveryMode()) {
    console.log(`[engine] Skipping ${pair.pairId} due to recovery mode`);
    return;
  }
  
  // CRITICAL SAFETY: Only use the centralized safety configuration
  const liveTradingEnabled = cfg.safety.enableLiveTrading;
  
  // RANGE: only emit quotes if projected edge >= minEdgeBps simulated
  // In REAL datasource, try fetching a quote to adjust projected edge (still simulated fills)
  try {
    console.log(`[engine] Processing ${pair.pairId} (datasource: ${cfg.datasource})`);
    const row = (await db.select().from(tradingPairs).where(eq(tradingPairs.symbol, pair.pairId)).limit(1))[0];
    console.log(`[engine] Database lookup for ${pair.pairId}: ${row ? 'found' : 'not found'}`);
    if (cfg.datasource === 'REAL' && row?.baseAddress && row?.quoteAddress) {
       const chain = mapChain(row.chain);
       
       // Safety check: ensure contra asset is USDC for proper sizing
       if (chain === 'solana' && row.quoteAddress !== cfg.trading.usdcMintSol) {
         console.warn(`[engine] Non-USDC contra asset: ${row.quoteAddress}, sizing conversion not implemented`);
         return;
       }
             // Dry-run quotes unless live trading explicitly enabled
       // Use proper notional sizing - no more tiny quotes
       const testQty = chain === 'solana' ? String(cfg.trading.defaultOrderNotionalUsd) : '10';
      const botMode = (process.env.BOT_MODE || 'PRUDENT').toUpperCase();
      // SNIPE-specific tighter limits
      const isSnipe = pair.mode === 'SNIPE';
      const slippageBps = isSnipe ? cfg.trading.snipe.maxSlippageBps : (botMode === 'DEGEN' ? 100 : (chain === 'solana' ? 25 : 20));
      const maxPriceImpactBps = isSnipe ? cfg.trading.snipe.maxPriceImpactBps : (botMode === 'DEGEN' ? 100 : (chain === 'solana' ? 25 : 20));

      // Determine per-trade notional based on real bankroll
      const bankroll = await bankrollManager.getBankroll();
      const targetNotional = isSnipe
        ? cfg.trading.snipe.entryUsd
        : (bankroll.totalUsd > 0 ? Math.max(1, bankroll.totalUsd * 0.003) : undefined); // 0.3% of bankroll, min $1
      // Use proper order builder to ensure correct quantity semantics
      const orderParams = buildOrder({
        baseAddress: row.baseAddress,
        quoteAddress: row.quoteAddress,
        chain,
        baseDecimals: 8,
        quoteDecimals: 6
      }, 'buyBaseWithQuote', targetNotional || cfg.trading.defaultOrderNotionalUsd);

             console.log(`[engine] Requesting quote for ${pair.pairId} with params:`, {
         type: 'market',
         baseAddress: row.baseAddress,
         quoteAddress: row.quoteAddress,
         chain,
         slippageBps,
         maxPriceImpactBps,
         degenMode: botMode === 'DEGEN',
         targetNotional: targetNotional || cfg.trading.defaultOrderNotionalUsd
       });
       
       const quote = await defGetQuote({
         type: 'market',
         ...orderParams,
         slippageBps,
         maxPriceImpactBps,
         degenMode: botMode === 'DEGEN',
       }).catch((error) => {
         console.error(`[engine] Quote failed for ${pair.pairId}:`, error);
         return undefined;
       });
       
       console.log(`[engine] Quote result for ${pair.pairId}:`, quote ? 'success' : 'failed');

             if (!liveTradingEnabled) {
         // Simulate an order event using quote only
         if (quote) {
           // compute net edge using metadata if we have notional/fee
           const feeBps = quote.estFeeBps ?? 0;
           const slipBps = Math.max(0, Number(quote.quotedPriceImpactBps || 0));
           const projEdge = pair.projectedNetEdgeBps + feeBps + slipBps; // reverse to get spread approximation
           const netEdge = projEdge - feeBps - slipBps;
           // log decision breakdown
           console.log(`[engine] netEdge for ${pair.pairId}: proj=${projEdge.toFixed(1)} fee=${feeBps.toFixed(1)} slip=${slipBps.toFixed(1)} => net=${netEdge.toFixed(1)}`);
           
                       // Check if we should proceed with paper trading
            if (netEdge >= 8) { // Minimum edge threshold
              console.log(`[engine] Proceeding with paper trading for ${pair.pairId} (netEdge=${netEdge.toFixed(1)}bps)`);
              
              bus.publish({
                id: `sim_${Date.now()}`,
                ts: Date.now(),
                type: 'ORDER_PLACED',
                pairId: pair.pairId,
                mode: pair.mode,
                side: 'buy', // Changed to buy to match the quote side
                price: Number(pair.price),
                size: 0,
                simulated: true,
              });
            } else {
              console.log(`[engine] Skipping ${pair.pairId} due to netEdge=${netEdge.toFixed(1)}bps < 8bps threshold`);
            }
         }
       } else {
        // CRITICAL SAFETY: Double-check live trading is enabled before any live execution
        if (!cfg.safety.enableLiveTrading) {
          console.warn(`[engine] SAFETY VIOLATION: Live trading path attempted but live trading is disabled!`);
          return;
        }
        
        // Live trading path (RANGE): conservative passivity proxy
        if (quote && quote.quotedPriceImpactBps <= cfg.definitive.maxPriceImpactBps) {
          // Skip orders below minimum notional
          const minNotionalUsd = cfg.trading.engineMinNotionalUsd;
          const fromNotional = Number(quote.raw?.metadata?.fromNotional);
          if (!Number.isFinite(fromNotional) || fromNotional < minNotionalUsd) {
            console.log(`[engine] Skip: notional ${fromNotional} < ${minNotionalUsd} USD`);
            return;
          }

          // Sync risk manager with current portfolio before risk check
          try {
            await riskManager.syncWithPortfolio();
          } catch (error) {
            console.warn(`[engine] Failed to sync risk manager before trade: ${error}`);
          }

          // Risk management check
          const riskCheck = riskManager.checkTradeAllowed(
            fromNotional,
            quote.quotedPriceImpactBps,
            quote.estFeeBps || 0,
            pair.pairId.split('/')[0] // Extract base symbol from pairId
          );

          if (!riskCheck.allowed) {
            console.warn(`[engine] Risk check failed for ${pair.pairId}: ${riskCheck.reason} (${riskCheck.riskLevel})`);
            return;
          }

          console.log(`[engine] Risk check passed for ${pair.pairId} (${riskCheck.riskLevel})`);
           
                       try {
             // Get the raw quote response and compute display price
             const quoteResp = quote.raw || quote;
             const displayPrice = computeDisplayPrice({
               baseSymbol: pair.pairId.split('/')[0],
               quoteSymbol: pair.pairId.split('/')[1],
               baseAddress: row.baseAddress,
               quoteAddress: row.quoteAddress
             }, quoteResp);
             
             // Safe symbol fallbacks
             const base = pair.pairId.split('/')[0] ?? 'UNKNOWN';
             const quoteSymbol = pair.pairId.split('/')[1] ?? 'UNKNOWN';
             console.log(`[engine] Submitting live order for ${base}/${quote} at ~${displayPrice.toFixed(6)} ${quote} per ${base} side=buy`);
           const clientOrderId = `degen-${chain}-${pair.pairId}-${Date.now()}`;
           // Use proper order builder for consistent quantity semantics
           const tradeParams = buildOrder({
             baseAddress: row.baseAddress!,
             quoteAddress: row.quoteAddress!,
             chain,
             baseDecimals: 8,
             quoteDecimals: 6
           }, 'buyBaseWithQuote', cfg.trading.defaultOrderNotionalUsd);

           const submitRes = await withRecovery(async () => {
             return await submitTrade({
               ...tradeParams,
               side: 'buy',
               slippageBps: quote.estFeeBps ? cfg.definitive.defaultSlippageBps : cfg.definitive.defaultSlippageBps,
               maxPriceImpactBps: cfg.definitive.maxPriceImpactBps,
               clientOrderId,
             });
           }, `submitTrade-${pair.pairId}`);

           if (!submitRes) {
             console.warn(`[engine] Trade submission failed for ${pair.pairId} due to recovery mode`);
             return;
           }
           console.log(`[engine] Submit response id=${submitRes?.orderId || submitRes?.id || 'N/A'}`);
           
           // Update position book for live trading
           const notionalUsd = Number(quote.raw?.metadata?.fromNotional) || cfg.trading.defaultOrderNotionalUsd;
           const baseQty = notionalUsd / displayPrice;
           
           positionBook.onBuyFill(pair.pairId, baseQty, displayPrice, notionalUsd);
           console.log(`[engine] Updated position book: ${pair.pairId} qty=${baseQty.toFixed(6)} @ $${displayPrice.toFixed(6)}`);
           
           // Sync risk manager with actual portfolio after trade
           try {
             await riskManager.syncWithPortfolio();
           } catch (error) {
             console.warn(`[engine] Failed to sync risk manager after trade: ${error}`);
           }
           
           bus.publish({
             id: String(submitRes?.orderId || submitRes?.id || `ord_${Date.now()}`),
             ts: Date.now(),
             type: 'ORDER_PLACED',
             pairId: pair.pairId,
             mode: pair.mode,
             side: 'buy',
             price: Number(pair.price),
             size: 0,
             orderId: String(submitRes?.orderId || submitRes?.id || ''),
           });
           // Persist ORDER_PLACED for Logs view
           try {
             const pairRow = await db.select().from(tradingPairs).where(eq(tradingPairs.symbol, pair.pairId)).limit(1);
             const pairDbId = pairRow[0]?.id;
             await db.insert(orderEvents).values({
               type: 'ORDER_PLACED' as any,
               pairId: pairDbId,
               mode: pair.mode as any,
               side: 'buy' as any,
               price: String(pair.price ?? 0),
               size: '0',
             } as any);
           } catch {}
           // Kick a venue refresh after order submission (rate limited implicitly by serial queue)
           try {
             const pf = await getPortfolioBalances();
             if (typeof pf?.totalUsd === 'number') {
               bus.publish({ type: 'venue-update', totalUsd: pf.totalUsd });
             }
           } catch {}
           
           // Evaluate exits for live trading
           if (cfg.exits?.enabled) {
             try {
               const bankroll = await bankrollManager.getBankroll();
               const dailyPnlUsd = 0; // TODO: Calculate from actual trades
               console.log(`[engine] Evaluating exits after live trade - bankroll: $${bankroll.totalUsd}`);
               const { evaluateAndSellPositions } = await import('./sell');
               await evaluateAndSellPositions(bankroll.totalUsd, dailyPnlUsd);
             } catch (error) {
               console.error('[engine] Error evaluating exits after live trade:', error);
             }
           }
         } catch (e) {
           // Emit warning event on failure
           bus.publish({
             id: `warn_${Date.now()}`,
             ts: Date.now(),
             type: 'API_WARN',
             pairId: pair.pairId,
             mode: pair.mode,
             reason: (e as Error).message,
           });
         }
       }
     }
   }
 } catch (error) {
   console.error(`[engine] Error processing ${pair.pairId}:`, error);
 }

 // Only simulate fills in PAPER mode or when live trading is disabled
 if (!cfg.safety.enableLiveTrading) {
   console.log(`[engine] Calling maybeFill() for ${pair.pairId} in paper mode`);
   const fill = maybeFill(pair);
   if (fill) {
     console.log(`[engine] Paper fill generated for ${pair.pairId}: ${fill.side} ${fill.size} @ $${fill.price}`);
     bus.publish(fill);
     // Persist to DB for logs route (paper only)
     const pairRow = await db.select().from(tradingPairs).where(eq(tradingPairs.symbol, pair.pairId)).limit(1);
     const pairId = pairRow[0]?.id;
     const chain = (pairRow[0]?.chain || '').toUpperCase();
           // Get real fees from API or use chain-specific defaults
      const defaultFeeBps = chain === 'ETH' ? 15 : 8; // TODO: Get from Definitive API
     await db.insert(orderEvents).values({
       type: fill.type,
       pairId,
       mode: fill.mode,
       side: fill.side,
       price: String(fill.price ?? 0),
       size: String(fill.size ?? 0),
       pnlAfterFees: String(fill.pnlAfterFees ?? 0),
       feeBps: defaultFeeBps,
     });
   }
 }
}

function mapChain(dbChain: string): string {
 const c = dbChain.toUpperCase();
 if (c === 'SOL') return 'solana';
 if (c === 'ETH') return 'ethereum';
 if (c === 'BASE') return 'base';
 return cfg.definitive.defaultChain;
}

function chooseQtyForNotional(chain: string, notionalUsd: number, price: number | undefined): string {
 // For Solana BUY orders: qty should be in contra units (USDC), not base units
 // For Solana SELL orders: qty should be in base units (token)
 // For EVM: similar logic but different decimals
 
 const p = Number(price || 0);
 if (!(p > 0)) {
   // Fallback to proper notional sizes
   return String((chain === 'solana') ? cfg.trading.defaultOrderNotionalUsd.toFixed(8) : '10.000000');
 }
 
 // For Solana BUY: qty = notional (since notional is in USDC)
 // For Solana SELL: qty = notional / price (convert USD to base tokens)
 // For EVM: similar logic
 const qty = notionalUsd; // For buys, qty is the contra spend amount
 
 // Fixed-decimal formatting
 const decimals = chain === 'solana' ? 8 : 6;
 const rounded = Math.max(0, Math.round(qty * Math.pow(10, decimals)) / Math.pow(10, decimals));
 return rounded.toFixed(decimals);
}


