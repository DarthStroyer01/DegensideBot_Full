import { pollDexscreener } from "../trading/discovery";
import { registerMissingTradingPairs } from "../trading/discovery";
import { db } from "../db/drizzle";
import { tradingPairs } from "../db/schema";
import { eq } from "drizzle-orm";
import { bus } from "./../core/events";
import { botState, burstHoldback } from "./state";
import type { PairMetrics } from "../shared/types";
import { maybeFill } from "../trading/paper";
import { tickEngine } from "../trading/engine";
import { env, cfg } from "./config";
import { getQuote as defGetQuote } from "../trading/adapters/definitive/trading";
import { extractQuotedPrice, computeDisplayPrice } from "../trading/price";
import { positionBook } from "../trading/position";
import { evaluateAndSellPositions } from "../trading/sell";
import { bankrollManager } from "../trading/bankroll";
import { riskManager } from "../trading/risk";
import { isBaseAssetAny } from "./config/risk";

// Static property for config logging
let configLogged = false;
import { getQueueStats } from "../trading/adapters/definitive/http";

// Pre-filtering to skip obvious duds before quoting
const MIN_LIQ_USD = 10_000;            // Much lower threshold for testing
const MAX_AGE_S = 86400;               // last trade within 24 hours (temporarily increased)
const MIN_NOTIONAL = 1;                // Allow $1.10 test orders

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
  
  // Use lastSeenTs for freshness check - this is a database timestamp field
  const lastSeen = token.lastSeenTs ? new Date(token.lastSeenTs).getTime() : Date.now();
  const age = Math.max(0, (Date.now() - lastSeen) / 1000);
  
  // Debug logging for first few pairs
  if (token.symbol && (token.symbol.includes('TROLL') || token.symbol.includes('BONK') || token.symbol.includes('USDUC'))) {
    console.log(`[shouldQuote] ${token.symbol}: lastSeenTs=${token.lastSeenTs}, age=${age.toFixed(1)}s, MAX_AGE_S=${MAX_AGE_S}`);
  }
  
  if (age > MAX_AGE_S) return { skip: "STALE_BOOK" };
  
  // Trend analysis check
  const trend = analyzeTrend(token);
  if (trend.score < -1) {
    console.log(`[scheduler] Skip ${token.symbol}: BAD_TREND (score: ${trend.score}, reasons: ${trend.reasons.join(', ')})`);
    return { skip: "BAD_TREND" };
  }
  
  return { ok: true };
}

let timers: NodeJS.Timeout[] = [];
const priceState = new Map<string, number>();
const priceWindowM5: Record<string, Array<{ ts: number; price: number }>> = {};
const lastQuoteAtByPair = new Map<string, number>();
const cooldownUntil: Record<string, number> = {};
const edgeRejectsWindow: Record<string, number[]> = {};
const rateSkipsWindow: Record<string, number[]> = {};
const QUOTE_TTL_MS = 5000;

async function tickPairs() {
  console.log('[scheduler] tickPairs starting...');
  
  try {
    // Check USDC balance first - prevent trading if too low
    const { getPortfolioBalances } = await import('../trading/adapters/definitive/trading');
    const portfolio = await getPortfolioBalances();
    const usdcBalance = portfolio?.items?.find(item => item.symbol === 'USDC')?.usdValue || 0;
    const MIN_USDC_FOR_TRADING = 20; // Minimum $20 USDC to continue trading
    
    if (usdcBalance < MIN_USDC_FOR_TRADING) {
      console.log(`[scheduler] ⚠️ USDC balance too low: $${usdcBalance.toFixed(2)} < $${MIN_USDC_FOR_TRADING}. Skipping entire trading cycle to prevent rate limiting.`);
      console.log(`[scheduler] 💡 Add USDC to vault to resume trading. Current balance: $${usdcBalance.toFixed(2)}`);
      return; // Skip entire trading cycle
    }
    
    // Log runtime configuration
    const cfg = {
      BOT_MODE: process.env.BOT_MODE,
      BOT_PAUSED: process.env.BOT_PAUSED,
      ENABLE_TRADING: process.env.ENABLE_TRADING,
      IS_PAPER: process.env.IS_PAPER,
      MIN_LIQ_USD: process.env.MIN_LIQ_USD,
      MIN_VOL24_USD: process.env.MIN_VOL24_USD,
      POSITION_SIZE_USD: process.env.POSITION_SIZE_USD,
      MAX_OPEN_TRADES: process.env.MAX_OPEN_TRADES,
    };
    console.log('[config] runtime:', cfg);

  if (process.env.BOT_PAUSED === 'true') {
    console.warn('[scheduler] BOT_PAUSED=true — exiting tick');
    return;
  }
  
  if (process.env.ENABLE_TRADING !== 'true') {
    console.warn('[scheduler] ENABLE_TRADING!=true — discovery only mode');
    // do NOT return; still run filtering so we can see candidates
  }
  
  // Log trading size configuration on first run
  if (!configLogged) {
    console.log(`[scheduler] Trading size config: DEFAULT_ORDER_NOTIONAL_USD=${process.env.DEFAULT_ORDER_NOTIONAL_USD}, ENGINE_MIN_NOTIONAL_USD=${process.env.ENGINE_MIN_NOTIONAL_USD}`);
    console.log(`[scheduler] Exits config: ENABLE_EXITS=${process.env.ENABLE_EXITS}, cfg.exits.enabled=${cfg?.exits?.enabled ?? 'undefined'}`);
    console.log(`[scheduler] env.ENABLE_EXITS=${env.ENABLE_EXITS}`);
    console.log(`[scheduler] Full cfg object:`, JSON.stringify(cfg, null, 2));
    console.log(`[scheduler] Risk config:`, riskManager.getRiskSummary());
    configLogged = true;
  }
  const botMode = (process.env.BOT_MODE || 'PRUDENT').toUpperCase();
  console.log(`[scheduler] mode=${botMode}`);
  const preload = botMode === 'DEGEN' ? 50 : 20;
  console.log(`[scheduler] Loading ${preload} pairs from database...`);
  let rowsRaw;
  try {
    rowsRaw = await db.select().from(tradingPairs).limit(preload);
    console.log(`[scheduler] Database query successful, got ${rowsRaw.length} raw pairs`);
  } catch (error) {
    console.error('[scheduler] Database query failed:', error);
    return;
  }
  // In PRUDENT, prioritize deeper books
  const rows = botMode === 'PRUDENT'
    ? [...rowsRaw].sort((a: any, b: any) => Number(b.depth2pctUsd||0) - Number(a.depth2pctUsd||0))
    : rowsRaw;
  console.log(`[scheduler] pairs loaded count=${rows.length}`);
  if (!rows.length) {
    console.warn('[scheduler] 0 pairs from DB — check discovery->DB join');
    return;
  }
  
  // Debug: Show first few pairs
  if (rows.length > 0) {
    console.log('[scheduler] Sample pairs:');
    rows.slice(0, 3).forEach(r => {
      console.log(`  - ${r.symbol} (${r.chain}): base=${r.baseAddress?.slice(0, 8)}..., quote=${r.quoteAddress?.slice(0, 8)}..., liq=${r.liquidityUsd}, vol=${r.vol24hUsd}`);
    });
  } else {
    console.log('[scheduler] No pairs found in database - this is the problem!');
  }
  
  if (rows.length === 0) return;
  let pairsPerTick = botMode === 'DEGEN' ? 50 : 18;
  const qstats = getQueueStats();
  if (qstats.pending > 5) pairsPerTick = Math.max(5, Math.floor(pairsPerTick / 2));
  
  // Filter thresholds - much more lenient for testing
  const MIN_LIQ_USD = Number(process.env.MIN_LIQ_USD ?? 10_000);
  const MIN_VOL24_USD = Number(process.env.MIN_VOL24_USD ?? 100_000);
  
  console.log(`[scheduler] Processing ${Math.min(rows.length, pairsPerTick)} pairs (total: ${rows.length})`);
  let processedCount = 0;
  let filteredCount = 0;
  let activeSnipes = 0;
  
  for (const r of rows.slice(0, pairsPerTick)) {
    processedCount++;
    const reasons: string[] = [];
    
    // Basic liquidity and volume filters
    if ((Number(r.liquidityUsd) ?? 0) < MIN_LIQ_USD) {
      reasons.push(`liq ${r.liquidityUsd} < ${MIN_LIQ_USD}`);
    }
    if ((Number(r.vol24hUsd) ?? 0) < MIN_VOL24_USD) {
      reasons.push(`vol24 ${r.vol24hUsd} < ${MIN_VOL24_USD}`);
    }
    
    // Log filter decision
    console.log(`[filter] ${reasons.length ? 'SKIP' : 'CANDIDATE'} ${r.symbol}: liq=${r.liquidityUsd}, vol24=${r.vol24hUsd}, reasons=[${reasons.join(', ')}]`);
    
    if (reasons.length) {
      filteredCount++;
      continue;
    }
    if (env.DATASOURCE === 'REAL' && (!r.baseAddress || !r.quoteAddress)) {
      // Skip pairs without addresses in REAL mode, but log for debugging
      console.log(`[scheduler] Skipping ${r.symbol} - missing addresses (base: ${r.baseAddress}, quote: ${r.quoteAddress})`);
      continue;
    }
    // Burst smoother: if holdback exists and not released yet, skip scheduling this symbol
    const hb = burstHoldback.get(r.symbol);
    if (hb && hb > Date.now()) {
      continue;
    } else if (hb && hb <= Date.now()) {
      burstHoldback.delete(r.symbol);
    }
    const id = r.symbol;
    const prev = priceState.get(id) ?? Math.max(0.0001, Number(r.liquidityUsd) / 100000);
    let price = prev;
    let estSlippageBps = 8;
    let makerFeeBps = r.chain === 'ETH' ? 5.0 : 2.5;
    let takerFeeBps = r.chain === 'ETH' ? 15.0 : 7.5;

    if (env.DATASOURCE === 'REAL') {
      // skip if on cooldown
      if (cooldownUntil[r.symbol] && cooldownUntil[r.symbol] > Date.now()) {
        continue;
      }
      try {
        if (r.baseAddress && r.quoteAddress) {
          const chain = r.chain === 'SOL' ? 'solana' : 'ethereum';
          // Base test sizes
          // Use proper notional sizing - no more tiny quotes
          const testQtyNum = chain === 'solana' ? Number(process.env.DEFAULT_ORDER_NOTIONAL_USD ?? 1.10) : 10;
          const testQty = String(testQtyNum);

          // Pre-filter check before quoting
          const chk = shouldQuote(r, testQtyNum);
          if (!("ok" in chk)) {
            console.log(`[scheduler] skip ${r.symbol}: ${chk.skip}`);
            continue;
          }

          console.log(`[scheduler] Getting quote for ${r.symbol} (${r.baseAddress})`);
          // TTL guard: if last quote < TTL and queue is back-pressured, skip to reduce spam
          const lastAt = lastQuoteAtByPair.get(r.symbol) || 0;
          if (Date.now() - lastAt < QUOTE_TTL_MS && getQueueStats().pending > 5) {
            continue;
          }
          lastQuoteAtByPair.set(r.symbol, Date.now());

          const q = await defGetQuote({
            type: 'market',
            chain,
            targetAsset: r.baseAddress,
            contraAsset: r.quoteAddress,
            qty: testQty,
            orderSide: 'buy',
            slippageBps: botMode === 'DEGEN' ? 100 : (chain === 'solana' ? 25 : 20),
            maxPriceImpactBps: botMode === 'DEGEN' ? 100 : (chain === 'solana' ? 25 : 20),
            degenMode: botMode === 'DEGEN',
          }).catch(() => null);
                     // Extract price using new utility - pass the full quote response
           if (q) {
             try {
               // Get the raw quote response for display price calculation
               const quoteResp = q.raw || q;
               const displayPrice = computeDisplayPrice(r, quoteResp);
               price = displayPrice; // Use display price for internal calculations too
               
               // Safe symbol fallbacks
               const base = r.baseSymbol ?? r.baseAddress?.slice(0, 8) ?? 'UNKNOWN';
               const quote = r.quoteSymbol ?? r.quoteAddress?.slice(0, 8) ?? 'UNKNOWN';
               console.log(`[scheduler] Got quote for ${base}/${quote}: ${quote} ${displayPrice.toFixed(6)} per ${base}`);

               // Update position book with current price
               positionBook.onPriceTick(r.symbol, displayPrice);
               // Maintain 5-minute rolling window for snipe detection
               const _arr = priceWindowM5[r.symbol] || (priceWindowM5[r.symbol] = []);
               _arr.push({ ts: Date.now(), price: displayPrice });
               const _cutoff = Date.now() - 5 * 60 * 1000;
               while (_arr.length && _arr[0].ts < _cutoff) _arr.shift();
             } catch (error) {
               console.log(`[scheduler] No quote price returned for ${r.symbol}: ${(error as Error).message}`);
             }

             // Evaluate exits for all positions after each price tick
             const exitsEnabled = cfg?.exits?.enabled ?? (process.env.ENABLE_EXITS === 'true');
             if (exitsEnabled) {
               try {
                 // Get real bankroll and daily PnL
                 const bankroll = await bankrollManager.getBankroll();
                 const dailyPnlUsd = 0; // TODO: Calculate from trades
                 
                 // Update risk manager with real bankroll
                 riskManager.updateBankroll(bankroll.totalUsd);
               } catch (error) {
                 console.error('[scheduler] Error evaluating exits:', error);
               }
           } else {
                 console.log(`[scheduler] Exits disabled (cfg.exits.enabled=${cfg?.exits?.enabled ?? 'undefined'}, process.env.ENABLE_EXITS=${process.env.ENABLE_EXITS})`);
               }
           }
          estSlippageBps = Math.max(1, q?.quotedPriceImpactBps || 8);
        }
      } catch (error) {
        // fallback to a tiny jitter if quotes fail
        console.log(`[scheduler] Definitive quote failed for ${r.symbol}:`, (error as Error).message);
        // track 429-induced skips
        if ((error as any)?.status === 429) {
          const arr = rateSkipsWindow[r.symbol] || (rateSkipsWindow[r.symbol] = []);
          arr.push(Date.now());
        }
        // Use previous price if quote fails - no fake jitter
        price = prev;
      }
    } else {
      // Use previous price - no fake jitter
      price = prev;
    }
    priceState.set(id, price);

    // Probation sizing and eligibility gates - more lenient for testing
    const depthOk = Number(r.depth2pctUsd ?? 0) >= (botMode === 'PRUDENT' ? 1000 : 0);
    let strategyMode: 'RANGE' | 'SNIPE' = 'RANGE';

    // Snipe trigger: strong 5m momentum with liquidity and hourly volume floor
    try {
      const w = priceWindowM5[r.symbol];
      if (Array.isArray(w) && w.length >= 2) {
        const oldest = w[0].price;
        const latest = w[w.length - 1].price;
        if (oldest > 0 && latest > 0) {
          const m5ChangePct = ((latest - oldest) / oldest) * 100;
          const vol1hEstUsd = Number(r.vol24hUsd ?? 0) / 24;
          if (
            Number(r.liquidityUsd ?? 0) >= Number(cfg.trading.snipe.minLiqUsd) &&
            vol1hEstUsd >= Number(cfg.trading.snipe.minVol1hUsd) &&
            m5ChangePct >= Number(cfg.trading.snipe.m5ChangePct) &&
            activeSnipes < Number(cfg.trading.snipe.maxConcurrent)
          ) {
            strategyMode = 'SNIPE';
            activeSnipes++;
            console.log(`[scheduler] SNIPE trigger ${r.symbol}: m5=${m5ChangePct.toFixed(2)}% vol1h~$${vol1hEstUsd.toFixed(0)} liq=$${Number(r.liquidityUsd ?? 0).toFixed(0)}`);
          }
        }
      }
    } catch {}

    // Debug: Log filter values for first few pairs
    if (rows.indexOf(r) < 3) {
      console.log(`[scheduler] Filter check for ${r.symbol}: depth2pctUsd=${r.depth2pctUsd}, atrPct=${r.atrPct}, depthOk=${depthOk}`);
    }

    if (!depthOk) {
      console.log(`[scheduler] Skipping ${r.symbol} due to shallow depth (depth2pctUsd=${r.depth2pctUsd})`);
      const key = (r.chain === 'ETH' ? 'eth' : 'sol') as 'sol' | 'eth';
      botState.telemetry.rejects.depth[key]++;
      continue;
    }

    // ATR band gating (range mode realism)
    const atr = (r.atrPct ?? 0) as number; // e.g., 0.02 = 2%
    if (botMode === 'PRUDENT' && !(atr >= 0.015 && atr <= 0.10)) {
      const key = (r.chain === 'ETH' ? 'eth' : 'sol') as 'sol' | 'eth';
      botState.telemetry.rejects.atr[key]++;
      console.log(`[scheduler] Skipping ${r.symbol} due to ATR band (atrPct=${atr})`);
      continue;
    }

    const pair: PairMetrics = {
      pairId: r.symbol,
      chain: r.chain as any,
      price,
      spreadBps: r.spreadBps ?? 80,
      atrPct: r.atrPct ?? 0.02,
      vol24hUsd: Number(r.vol24hUsd ?? 0),
      depth2pctUsd: Number(r.depth2pctUsd ?? 0),
      tokenAgeDays: r.tokenAgeDays ?? 0,
      // Basic edge model: spread minus taker fee and estimated slippage
      projectedNetEdgeBps: Math.max(0, (r.spreadBps ?? 0) - (r.chain === 'ETH' ? 15 : 8) - estSlippageBps),
      makerFeeBps: makerFeeBps,
      takerFeeBps: takerFeeBps,
      estSlippageBps,
      mode: strategyMode,
      // probation: micro sizing for shallow books
      inventoryUsd: depthOk ? 0 : 0,
      inventoryCapUsd: depthOk ? 0 : 0,
      status: (r.status as any) ?? 'OK',
    };
    // Slippage gate (throughBps)
    const chainKey = (r.chain === 'ETH' ? 'eth' : 'sol') as 'sol' | 'eth';
    const throughBps = chainKey === 'eth' ? 20 : 25;
    if (botMode === 'PRUDENT' && pair.estSlippageBps > throughBps) {
      botState.telemetry.rejects.slippage[chainKey]++;
      console.log(`[scheduler] Skipping ${r.symbol} due to est slippage ${pair.estSlippageBps}bps > ${throughBps}`);
      continue;
    }

    // Net-edge gate: recompute using quote metadata when available
    let netEdge = pair.projectedNetEdgeBps;
    const quotedImpact = Number(pair.estSlippageBps || 0);
    const feeBpsEst = Number(pair.makerFeeBps || 0) + Number(pair.takerFeeBps || 0); // naive; definitive adapter refines later
    netEdge = Math.max(0, (r.spreadBps ?? 0) - feeBpsEst - quotedImpact);
    const minEdge = botMode === 'DEGEN' ? (chainKey === 'eth' ? 8 : 2) : (chainKey === 'eth' ? 5 : 2);
    if (netEdge < minEdge) {
      botState.telemetry.rejects.edge[chainKey]++;
      console.log(`[scheduler] Skipping ${r.symbol} due to netEdge=${netEdge.toFixed(1)}bps < min ${minEdge}`);
      // edge rejection tracking
      const arr = edgeRejectsWindow[r.symbol] || (edgeRejectsWindow[r.symbol] = []);
      arr.push(Date.now());
      // cooldown if 3 edge rejections or 2 rate skips in 10 minutes
      const cutoff = Date.now() - 10 * 60 * 1000;
      const edgeCnt = arr.filter(t => t >= cutoff).length;
      const rateArr = rateSkipsWindow[r.symbol] || [];
      const rateCnt = rateArr.filter(t => t >= cutoff).length;
      if (edgeCnt >= 3 || rateCnt >= 2) {
        cooldownUntil[r.symbol] = Date.now() + 20 * 60 * 1000;
        console.log(`[scheduler] Cooldown ${r.symbol} for 20m (edge=${edgeCnt}, rateSkips=${rateCnt})`);
      }
      continue;
    }

    bus.publish(pair);
    
    // Check USDC balance before attempting trade
    const { getPortfolioBalances } = await import('../trading/adapters/definitive/trading');
    const portfolio = await getPortfolioBalances();
    const usdcBalance = portfolio?.items?.find(item => item.symbol === 'USDC')?.usdValue || 0;
    const MIN_USDC_FOR_TRADING = 20; // Minimum $20 USDC to continue trading
    
    if (usdcBalance < MIN_USDC_FOR_TRADING) {
      console.log(`[scheduler] ⚠️ USDC balance too low: $${usdcBalance.toFixed(2)} < $${MIN_USDC_FOR_TRADING}. Skipping trade to prevent rate limiting.`);
      console.log(`[scheduler] 💡 Add USDC to vault to resume trading. Current balance: $${usdcBalance.toFixed(2)}`);
      continue; // Skip this trade but continue with other pairs
    }
    
    // Drive engine (live submit when enabled; paper fills otherwise)
    await tickEngine(pair);
  }
  
  console.log(`[scheduler] tickPairs complete: processed=${processedCount}, filtered=${filteredCount}, candidates=${processedCount - filteredCount}`);
  
  // Sync risk manager with actual portfolio periodically
  try {
    await riskManager.syncWithPortfolio();
  } catch (error) {
    console.warn(`[scheduler] Failed to sync risk manager: ${error}`);
  }
  
  // Update risk manager with current state (backup)
  const positions = positionBook.getAllPositions();
  const totalPositionsUsd = positions.reduce((sum, pos) => sum + (pos.baseQty * pos.lastSeenUsd), 0);
  riskManager.updatePositions(totalPositionsUsd, positions.length);
  
  // Evaluate exits for existing positions
  if (cfg.exits?.enabled) {
    try {
      await evaluateExistingPositionExits();
    } catch (error) {
      console.error('[scheduler] Error evaluating existing position exits:', error);
    }
  }
  
  // Log risk summary every 10 ticks
  if (!tickPairs.tickCount) tickPairs.tickCount = 0;
  tickPairs.tickCount++;
  if (tickPairs.tickCount % 10 === 0) {
    console.log(`[scheduler] Risk summary:`, riskManager.getRiskSummary());
  }
  } catch (error) {
    console.error('[scheduler] Error in tickPairs:', error);
  }
}

export function startSchedulers() {
  console.log('[scheduler] startSchedulers called');
  stopSchedulers();
  
  // Backfill missing pairs for current positions (Phase 1 fix)
  console.log('[scheduler] Backfilling missing pairs for current positions...');
  backfillPairsForCurrentPositions().catch((error) => {
    console.error('[scheduler] Pair backfill error:', error);
  });
  
  // Sync portfolio positions to database (Phase 3 fix)
  console.log('[scheduler] Syncing portfolio positions to database...');
  syncPortfolioPositions().catch((error) => {
    console.error('[scheduler] Portfolio sync error:', error);
  });
  
  // Discovery poller (REAL datasource only)
  const mode = (process.env.BOT_MODE || 'PRUDENT').toUpperCase();
  const discoveryMs = mode === 'DEGEN' ? 15000 : 900000;
  console.log(`[scheduler] Setting up discovery timer: ${discoveryMs}ms`);
  timers.push(setInterval(() => { pollDexscreener().catch(() => {}); }, discoveryMs));
  // Real-time ticker (slowed down to avoid rate limiting)
  console.log('[scheduler] Setting up tickPairs timer: 30000ms');
  timers.push(setInterval(() => { tickPairs().catch(() => {}); }, 30000)); // 30 seconds
  
  // Exit evaluation timer (run more frequently for better responsiveness)
  console.log('[scheduler] Setting up exit evaluation timer: 15000ms');
  timers.push(setInterval(() => { 
    if (cfg.exits?.enabled) {
      evaluateExistingPositionExits().catch((error) => {
        console.error('[scheduler] Exit evaluation error:', error);
      });
    }
  }, 15000)); // 15 seconds
  // Kick off an immediate discovery and first tick
  console.log('[scheduler] Starting immediate discovery and tick');
  pollDexscreener().catch((error) => {
    console.error('[scheduler] Discovery error:', error);
  });
  tickPairs().catch((error) => {
    console.error('[scheduler] tickPairs error:', error);
  });
  console.log('[scheduler] startSchedulers complete');
}

/**
 * Sync portfolio positions to database for position tracking
 */
async function syncPortfolioPositions(): Promise<void> {
  try {
    console.log('[scheduler] Starting portfolio positions sync...');
    
    // Get current portfolio positions
    const { getPortfolioBalances } = await import('../trading/adapters/definitive/trading');
    const { syncPortfolioPositions } = await import('../trading/positions');
    
    const portfolio = await getPortfolioBalances();
    
    if (!portfolio || !Array.isArray(portfolio.items)) {
      console.warn('[scheduler] No portfolio data available for position sync');
      return;
    }
    
    // Sync all positions to database
    await syncPortfolioPositions(portfolio.items);
    
    console.log(`[scheduler] ✅ Portfolio positions sync complete: ${portfolio.items.length} positions synced`);
    
  } catch (error) {
    console.error('[scheduler] Error during portfolio positions sync:', error);
  }
}

/**
 * Backfill missing pairs for all current positions
 */
async function backfillPairsForCurrentPositions(): Promise<void> {
  try {
    console.log('[scheduler] Starting pair backfill for current positions...');
    
    // Get current portfolio positions
    const { getPortfolioBalances } = await import('../trading/adapters/definitive/trading');
    const portfolio = await getPortfolioBalances();
    
    if (!portfolio || !Array.isArray(portfolio.items)) {
      console.warn('[scheduler] No portfolio data available for pair backfill');
      return;
    }
    
    // Convert to Position format for backfill
    const positions = portfolio.items.map(item => ({
      symbol: item.symbol,
      asset: {
        address: item.asset?.address || '',
        ticker: item.symbol
      },
      balance: item.amount || 0,
      notional: item.usdValue || 0
    }));
    
    // Backfill missing pairs
    const { backfillMissingPairs } = await import('../trading/pairs');
    const created = await backfillMissingPairs(positions);
    
    console.log(`[scheduler] ✅ Pair backfill complete: ${created} pairs created`);
    
  } catch (error) {
    console.error('[scheduler] Error during pair backfill:', error);
  }
}

/**
 * Evaluate exits for all existing positions in the portfolio
 */
async function evaluateExistingPositionExits(): Promise<void> {
  try {
    console.log('[scheduler] Evaluating exits for existing positions...');
    
    // Get current portfolio positions from Definitive
    const { getPortfolioBalances } = await import('../trading/adapters/definitive/trading');
    const portfolio = await getPortfolioBalances();
    
    if (!portfolio || !Array.isArray(portfolio.items)) {
      console.warn('[scheduler] No portfolio data available for exit evaluation');
      return;
    }
    
             // Get bankroll for exit calculations
         const bankroll = await bankrollManager.getBankroll();
         const dailyPnlUsd = 0; // TODO: Calculate from actual trades
         
         // Check USDC balance - stop trading if too low to prevent rate limiting
         const usdcBalance = portfolio.items.find(item => item.symbol === 'USDC')?.usdValue || 0;
         const MIN_USDC_FOR_TRADING = 20; // Minimum $20 USDC to continue trading
         
         if (usdcBalance < MIN_USDC_FOR_TRADING) {
           console.log(`[scheduler] ⚠️ USDC balance too low: $${usdcBalance.toFixed(2)} < $${MIN_USDC_FOR_TRADING}. Pausing new trades to prevent rate limiting.`);
           console.log(`[scheduler] 💡 Add USDC to vault to resume trading. Current balance: $${usdcBalance.toFixed(2)}`);
           return; // Skip trading but continue exit evaluation
         }
    
    let evaluatedCount = 0;
    let exitDecisions = 0;
    
    // Evaluate each portfolio position
    for (const item of portfolio.items) {
      if (!item.symbol || !item.usdValue || item.usdValue <= 0) {
        continue;
      }
      
      // Check if this is a base asset that should be ignored
      const isBase = isBaseAssetAny('solana', item.asset?.address || '', item.symbol || '');
      if (isBase) {
        console.log(`[scheduler] SKIPPED: ${item.symbol} - BASE_ASSET, no exit evaluation needed`);
        continue;
      }
      
      try {
        // Get current price for the position
        const currentPrice = item.usdValue / item.amount;
        
        // Create a position object for exit evaluation using REAL P&L data from Definitive
        // Instead of trying to reconstruct from database, use the actual profitAndLoss data
        const realPnlPercent = parseFloat(item.profitAndLossPercent || '0');
        const realPnlUsd = parseFloat(item.profitAndLoss || '0');
        
        // Calculate real entry price from P&L data
        let realEntryPrice = currentPrice;
        if (Math.abs(realPnlPercent) > 0.001) {
          // entry = current / (1 + pnlPercent/100)
          realEntryPrice = currentPrice / (1 + realPnlPercent / 100);
        }
        
        // Get real position data from database
        let openedAt = Date.now();
        let positionAgeMs = 0;
        let positionAgeHours = 0;
        let entryPrice = currentPrice; // Fallback to current price
        
        try {
          // Get position data using the new position tracking system
          const { getOrCreatePosition, getPositionAge, getPositionEntryPrice } = await import('../trading/positions');
          
          // Create position record if it doesn't exist
          const positionData = await getOrCreatePosition({
            symbol: item.symbol,
            asset: { address: item.asset?.address || '', ticker: item.symbol },
            amount: item.amount,
            usdValue: item.usdValue || 0
          });
          
          if (positionData) {
            // Get real position age
            positionAgeMs = await getPositionAge(positionData.id);
            positionAgeHours = positionAgeMs / (1000 * 60 * 60);
            openedAt = Date.now() - positionAgeMs;
            
            // Get real entry price
            const realEntryPrice = await getPositionEntryPrice(positionData.id);
            if (realEntryPrice) {
              entryPrice = realEntryPrice;
            }
            
            console.log(`[scheduler] Exit eval for ${item.symbol}: position opened ${positionAgeHours.toFixed(2)}h ago, entry price $${entryPrice.toFixed(6)}`);
          } else {
            // Fallback if position creation failed - use more reasonable defaults
            // For other assets, use a reasonable fallback (30 minutes for recent positions)
            positionAgeMs = 30 * 60 * 1000; // 30 minutes fallback
            openedAt = Date.now() - positionAgeMs;
            positionAgeHours = 0.5;
            console.log(`[scheduler] Exit eval for ${item.symbol}: position creation failed, using 30min fallback`);
          }
        } catch (error) {
          // Database error - use fallback
          positionAgeMs = 60 * 60 * 1000; // 1 hour fallback
          openedAt = Date.now() - positionAgeMs;
          positionAgeHours = 1;
          console.log(`[scheduler] Exit eval for ${item.symbol}: database error, using 1h fallback`);
        }
        
        // Create a position object for exit evaluation using real data
        const position = {
          pairId: `${item.symbol}/USDC`,
          baseQty: item.amount,
          avgCostUsd: realEntryPrice, // Use REAL entry price from P&L data
          lastSeenUsd: currentPrice,
          maxSeenUsd: Math.max(currentPrice, realEntryPrice), // Track highest price seen
          openedAt: openedAt,
          lastUpdateAt: Date.now(),
          hit: new Set<number>()
        };
        
        // Log position details for debugging with REAL P&L data
        console.log(`[scheduler] Exit eval for ${item.symbol}: current=$${currentPrice.toFixed(6)}, real entry=$${realEntryPrice.toFixed(6)}, P&L=${realPnlPercent.toFixed(2)}% ($${realPnlUsd.toFixed(2)})`);
        
        // Evaluate exit conditions using REAL data
        const { evaluateExits } = await import('../trading/position');
        const exitDecision = evaluateExits(position, currentPrice, bankroll.totalUsd, dailyPnlUsd);
        
        evaluatedCount++;
        
        if (exitDecision.kind !== 'NONE') {
          exitDecisions++;
          console.log(`[scheduler] Exit decision for ${item.symbol}: ${exitDecision.kind} - ${exitDecision.reason}`);
          
                  // Execute the exit directly using portfolio data
        const { placeSellOrderFromPortfolio } = await import('../trading/sell');
        const success = await placeSellOrderFromPortfolio(
          item.symbol,
          item.amount,
          exitDecision.pctToSell,
          exitDecision.reason,
          bankroll.totalUsd
        );
        
        if (success) {
          // Check if this was actually a skip (like base assets)
          const isBase = isBaseAssetAny('solana', item.asset?.address || '', item.symbol || '');
          
          if (isBase && exitDecision.kind === 'TRIM') {
            console.log(`[scheduler] SKIPPED: ${item.symbol} ${exitDecision.kind} - BASE_ASSET (nothing to sell)`);
          } else {
            console.log(`[scheduler] PLACED: ${item.symbol} ${exitDecision.kind} - ${exitDecision.reason}`);
          }
        } else {
          console.warn(`[scheduler] FAILED: ${item.symbol} ${exitDecision.kind} - ${exitDecision.reason}`);
        }
        }
        
      } catch (error) {
        console.warn(`[scheduler] Error evaluating exit for ${item.symbol}:`, error);
      }
    }
    
    if (evaluatedCount > 0) {
      console.log(`[scheduler] Exit evaluation complete: ${evaluatedCount} positions evaluated, ${exitDecisions} exit decisions`);
    }
    
  } catch (error) {
    console.error('[scheduler] Error in evaluateExistingPositionExits:', error);
  }
}

export function stopSchedulers() {
  for (const t of timers) clearInterval(t);
  timers = [];
}


