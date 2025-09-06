import { env, cfg } from "../core/config";
import { db } from "../db/drizzle";
import { tradingPairs } from "../db/schema";
import { botState, burstHoldback } from "../core/state";
import { sql } from "drizzle-orm";
import { getQuote as defGetQuote } from "./adapters/definitive/trading";

// Helper to normalize pair data for consistent upserts
function normalizePair(p: { symbol: string; chain: string }) {
  return {
    symbol: p.symbol.trim(),         // keep case; venues are caseful
    chain: p.chain.toUpperCase().trim(), // use 'SOL', 'ETH'
  };
}

// Look up Birdeye markets for a token and pick the best USDC market if present
async function findUsdcMarketForToken(tokenAddress: string): Promise<any | null> {
  try {
    // Per Birdeye docs, the token markets route lives under /defi/token/markets (no v3)
    const marketsBase = env.BIRDEYE_MARKETS_URL || `${env.BIRDEYE_BASE}/defi/token/markets`;
    const url = `${marketsBase}?address=${encodeURIComponent(tokenAddress)}`;
    const res = await fetch(url, {
      headers: {
        'x-api-key': env.BIRDEYE_API_KEY || '',
        'x-chain': 'solana',
        'accept': 'application/json'
      }
    });
    if (!res.ok) {
      console.log(`[discovery] Birdeye markets fetch failed ${res.status} ${res.statusText} for ${url}`);
      return null;
    }
    const data: any = await res.json();
    const markets: any[] = data?.data?.markets || data?.markets || data?.data || [];
    if (!Array.isArray(markets)) return null;

    const usdcMint = env.USDC_MINT_SOL;

    const candidates = markets.filter((m: any) => {
      // Try common field names for base/quote mint addresses
      const base = m.baseMint || m.baseAddress || m.base || m.base_token_mint || '';
      const quote = m.quoteMint || m.quoteAddress || m.quote || m.quote_token_mint || '';
      return (
        (base === tokenAddress && quote === usdcMint) ||
        (quote === tokenAddress && base === usdcMint)
      );
    });

    if (candidates.length === 0) return null;

    // Pick highest liquidity candidate
    candidates.sort((a: any, b: any) => {
      const aliq = Number(a.liquidityUsd ?? a.liquidity?.usd ?? a.reserve_usd ?? 0);
      const bliq = Number(b.liquidityUsd ?? b.liquidity?.usd ?? b.reserve_usd ?? 0);
      return bliq - aliq;
    });
    return candidates[0];
  } catch (e) {
    console.log('[discovery] Birdeye markets error', (e as Error).message);
    return null;
  }
}

// Fallback: probe Definitive for a tiny TOKEN/USDC route to validate tradability
async function hasViableUsdcRoute(tokenAddress: string): Promise<boolean> {
  try {
    const qty = String(cfg.trading.defaultOrderNotionalUsd);
    const q = await defGetQuote({
      type: 'market',
      chain: 'solana',
      targetAsset: tokenAddress,
      contraAsset: env.USDC_MINT_SOL,
      qty,
      orderSide: 'buy',
      slippageBps: cfg.trading.snipe?.maxSlippageBps ?? cfg.definitive.defaultSlippageBps,
      maxPriceImpactBps: cfg.trading.snipe?.maxPriceImpactBps ?? cfg.definitive.maxPriceImpactBps,
      degenMode: (process.env.BOT_MODE || 'PRUDENT').toUpperCase() === 'DEGEN'
    }).catch(() => null);
    if (!q) return false;
    const impact = Number(q.quotedPriceImpactBps ?? Infinity);
    const cap = cfg.trading.snipe?.maxPriceImpactBps ?? cfg.definitive.maxPriceImpactBps;
    return Number.isFinite(impact) && impact <= cap;
  } catch {
    return false;
  }
}

type DexScreenerPair = {
  chainId: string;
  symbol: string;
  baseToken?: { symbol?: string; address?: string };
  quoteToken?: { symbol?: string; address?: string };
  liquidity?: { usd?: number };
  volume?: { h24?: number };
  priceChange?: { h24?: number };
  fdv?: number;
  pairCreatedAt?: number;
  info?: { address?: string };
  priceNative?: string;
  priceUsd?: string;
};

export async function pollDexscreener(): Promise<void> {
  if (env.DATASOURCE !== 'REAL') return;
  try {
    // First, register any missing trading pairs that have been traded but aren't in DB
    await registerMissingTradingPairs();
    
    const botMode = (process.env.BOT_MODE || 'PRUDENT').toUpperCase();
    const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
    const pagePause = async () => { await sleep(1000); };
    const r = botState.risk;
    
    // Clean up old pairs (older than 24 hours) - but only if they have no order events
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    try {
      // Delete pairs that are old AND have no associated order events
      await db.delete(tradingPairs)
        .where(sql`${tradingPairs.lastSeenTs} < ${oneDayAgo} AND ${tradingPairs.id} NOT IN (
          SELECT DISTINCT pair_id FROM order_events WHERE pair_id IS NOT NULL
        )`);
      console.log('[discovery] Cleaned up old pairs without order events');
    } catch (e) {
      console.log('[discovery] Could not clean up old pairs (may have order events):', (e as Error).message);
    }

    // 1) SOLANA via Birdeye API - fetch multiple pages for variety
    try {
      const birdeyeUrl = `${env.BIRDEYE_BASE}/defi/tokenlist`;
      
      // Fetch multiple pages to get more variety, with some randomization
      const baseOffsets = [0, 50, 100, 150, 200];
      const randomOffset = 0; // No fake randomness
      const offsets = baseOffsets.map(o => o + randomOffset);
      let allTokens: any[] = [];
      
      for (const offset of offsets) {
        const url = `${birdeyeUrl}?offset=${offset}&limit=50`;
        console.log(`[discovery] Fetching from Birdeye: ${url}`);
        
        const res = await fetch(url, {
          headers: { 
            'x-api-key': env.BIRDEYE_API_KEY || '',
            'x-chain': 'solana',
            'accept': 'application/json'
          }
        });
        
        console.log(`[discovery] Birdeye response: ${res.status} ${res.statusText}`);
        
        if (res.ok) {
          const data: any = await res.json();
          const tokens: any[] = data?.data?.tokens || [];
          allTokens.push(...tokens);
          console.log(`[discovery] Got ${tokens.length} tokens from offset ${offset}`);
          // Respect ~1 RPS with jitter
          await pagePause();
        } else {
          console.log(`[discovery] Birdeye API error at offset ${offset}: ${res.status}`);
          break;
        }
      }
      
      console.log(`[discovery] Total tokens collected: ${allTokens.length}`);
      
      // Debug: Log first token structure to see available fields
      if (allTokens.length > 0) {
        console.log(`[discovery] First token fields:`, Object.keys(allTokens[0]));
        console.log(`[discovery] Sample token:`, JSON.stringify(allTokens[0], null, 2));
      }
      
      // Enhanced trend analysis filter
      const trending = allTokens
        .filter(t => {
          const vol24h = t.v24hUSD ?? 0;
          const priceChange = t.v24hChangePercent ?? 0;
          const liquidity = t.liquidity ?? 0;
          const marketCap = t.mc ?? 0;
          
          // Basic filters
          const volOk = vol24h > 15000;
          const liqThreshold = botMode === 'DEGEN' ? 10000 : 50000;
          const liqOk = liquidity > liqThreshold;
          
          // Enhanced trend analysis
          const isTrendingUp = priceChange > 5; // Strong upward momentum
          const isNotCrashing = priceChange > -15; // Not in freefall
          const hasReasonableMC = marketCap > 100000; // Not completely dead
          const isNotDead = vol24h > 50000; // Still has trading activity
          
          // Trend scoring (higher score = better trend)
          let trendScore = 0;
          if (priceChange > 20) trendScore += 3; // Strong pump
          else if (priceChange > 10) trendScore += 2; // Good momentum
          else if (priceChange > 5) trendScore += 1; // Slight uptrend
          else if (priceChange < -10) trendScore -= 2; // Downtrend penalty
          
          // Volume quality
          if (vol24h > 1000000) trendScore += 2; // High volume
          else if (vol24h > 100000) trendScore += 1; // Good volume
          
          // Liquidity quality
          if (liquidity > 1000000) trendScore += 1; // High liquidity
          
          // Market cap sanity
          if (marketCap > 10000000) trendScore += 1; // Established token
          
          // Log trend analysis for debugging
          if (volOk && liqOk && isNotCrashing && isNotDead) {
            console.log(`[trend] ${t.symbol}: ${priceChange.toFixed(1)}% change, $${vol24h.toLocaleString()} vol, score=${trendScore}`);
          }
          
          // Final filter: must meet basic criteria AND have decent trend score
          return volOk && liqOk && isNotCrashing && isNotDead && trendScore >= 0;
        })
        .sort((a, b) => (b.v24hUSD ?? 0) - (a.v24hUSD ?? 0)) // Sort by volume
        .slice(0, botMode === 'DEGEN' ? 80 : 40);
      
      console.log(`[discovery] Found ${trending.length} trending Solana tokens`);
      
      // Process the trending tokens
      const firstQuoteDelayBase = 30_000; // spread over next 2–3 ticks (~30–90s)
      let nNew = 0;
      for (const it of trending) {
        // Require a USDC pool for this token, but fall back to Definitive route probe
        let market = await findUsdcMarketForToken(it.address);
        if (!market) {
          const routable = await hasViableUsdcRoute(it.address);
          if (!routable) {
            console.log(`[discovery] Skipping ${it.symbol}: no USDC pool and no Definitive route`);
            continue;
          }
          console.log(`[discovery] ${it.symbol}: no Birdeye USDC market, but Definitive route OK — proceeding`);
        }

        // Prefer pool-level liquidity/volume if available
        const vol24 = Number(market.v24hUSD ?? market.volume24hUsd ?? market.volume_usd_24h ?? it.v24hUSD ?? 0);
        const liq = Number(market.liquidityUsd ?? market.liquidity?.usd ?? market.reserve_usd ?? it.liquidity ?? 0);
        const depth2pctUsd = liq * 0.4; // heuristic until we compute curve-based depth

        // Derive a symbol; fall back to token symbol/USDC
        const poolName = market?.name || market?.symbol || '';
        const rawSymbol = poolName && poolName.includes('/') ? poolName : `${it.symbol}/USDC`;
        const normalized = normalizePair({ symbol: rawSymbol, chain: 'SOL' });
        
        if (vol24 < r.minVol24hUsd) continue;
        if (depth2pctUsd < r.minDepth2pctUsd) continue;
        
        console.log(`[discovery] Adding/updating ${normalized.symbol} (vol: $${vol24.toLocaleString()}, liq: $${liq.toLocaleString()})`);
        try {
          await db.insert(tradingPairs).values({
            symbol: normalized.symbol,
            chain: normalized.chain,
            address: it.address,
            baseAddress: it.address,
            quoteAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
            liquidityUsd: String(liq),
            depth2pctUsd: String(depth2pctUsd),
            spreadBps: 80,
            atrPct: 0.02,
            vol24hUsd: String(vol24),
            tokenAgeDays: 0,
            status: 'OK',
            lastSeenTs: new Date()
          }).onConflictDoUpdate({
            target: [tradingPairs.symbol, tradingPairs.chain], // Target (symbol, chain) constraint
            set: {
              vol24hUsd: String(vol24),
              liquidityUsd: String(liq),
              depth2pctUsd: String(depth2pctUsd),
              lastSeenTs: new Date()
            }
          });
                     console.log(`[discovery] Added/updated ${normalized.symbol} (vol: $${vol24.toLocaleString()}, liq: $${liq.toLocaleString()})`);
         } catch (e) {
           console.log(`[discovery] Database error for ${normalized.symbol}:`, (e as Error).message);
         }

         // Burst smoothing registration for truly new additions
         try {
           // If we haven't seen this symbol before, set a holdback release in the next 30–90s
           if (!burstHoldback.has(normalized.symbol)) {
             nNew += 1;
                 // No fake jitter - use consistent delay
    burstHoldback.set(normalized.symbol, Date.now() + firstQuoteDelayBase);
           }
        } catch {}
      }
      if (nNew > 0) console.log(`[discovery] Registered ${nNew} new symbols for burst smoothing`);
    } catch (e) {
      console.log('[discovery] Birdeye error:', (e as Error).message);
    }

    // 2) EVM via GeckoTerminal
    try {
      const geckoUrl = env.GECKO_DISCOVERY_URL || `${env.GECKO_TERMINAL_BASE}/networks/eth/pools`;
      const res = await fetch(`${geckoUrl}?page=1`);
      if (res.ok) {
        const data: any = await res.json();
        const pools: any[] = data?.data || [];
                 for (const p of pools.slice(0, 50)) {
           const attrs = p.attributes || {};
           const rawSymbol = attrs?.name || 'UNKNOWN/ETH';
           const normalized = normalizePair({ symbol: rawSymbol, chain: 'ETH' });
           const vol24 = Number(attrs?.volume_usd_24h || 0);
           const liq = Number(attrs?.reserve_in_usd || 0);
           const depth2pctUsd = liq * 0.4;
           if (vol24 < r.minVol24hUsd) continue;
           if (depth2pctUsd < r.minDepth2pctUsd) continue;
           await db.insert(tradingPairs).values({
             symbol: normalized.symbol,
             chain: normalized.chain,
            address: attrs?.address,
            baseAddress: '',
            quoteAddress: '',
            liquidityUsd: String(liq),
            depth2pctUsd: String(depth2pctUsd),
            spreadBps: 120,
            atrPct: 0.03,
            vol24hUsd: String(vol24),
            tokenAgeDays: 0,
            status: 'OK'
          }).onConflictDoUpdate({
            target: [tradingPairs.symbol, tradingPairs.chain], // Target (symbol, chain) constraint
            set: {
              vol24hUsd: String(vol24),
              liquidityUsd: String(liq),
              depth2pctUsd: String(depth2pctUsd),
              lastSeenTs: new Date()
            }
          });
        }
      }
    } catch (e) {
      console.log('[discovery] gecko error', (e as Error).message);
    }
  } catch (e) {
    console.log('[discovery] error', (e as Error).message);
  }
}

// Function to register missing trading pairs that have been traded but aren't in DB
export async function registerMissingTradingPairs(): Promise<void> {
  try {
    // Get all unique pair symbols from order events that aren't in trading_pairs
    const result = await db.execute(sql`
      SELECT DISTINCT 
        SUBSTRING(oe.pair_id::text, 1, POSITION('/' IN oe.pair_id::text) - 1) as symbol,
        'SOL' as chain
      FROM order_events oe
      LEFT JOIN trading_pairs tp ON tp.symbol = oe.pair_id::text
      WHERE tp.id IS NULL 
        AND oe.pair_id::text LIKE '%/USDC'
        AND oe.pair_id::text != 'USDC/USDC'
    `);
    
    const missingPairs = result.rows || [];
    
    if (missingPairs.length > 0) {
      console.log(`[discovery] Found ${missingPairs.length} missing trading pairs from order events`);
      
      for (const pair of missingPairs) {
        const symbol = pair.symbol as string;
        if (!symbol) continue;
        
        console.log(`[discovery] Registering missing pair: ${symbol}/USDC`);
        try {
          const baseInsert = {
            symbol: `${symbol}/USDC`,
            chain: 'SOL',
            address: '', // Will be filled by discovery later
            baseAddress: '',
            quoteAddress: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', // USDC
            tokenAgeDays: 0,
            lastSeenTs: new Date()
          } as const;

          // In REAL mode, avoid placeholder metrics; insert paused until discovery populates
          if (env.DATASOURCE === 'REAL') {
            await db.insert(tradingPairs).values({
              ...baseInsert,
              status: 'PAUSE'
            }).onConflictDoUpdate({
              target: [tradingPairs.symbol, tradingPairs.chain],
              set: { lastSeenTs: new Date() }
            });
          } else {
            // In MOCK or tests, allow defaults for convenience
            await db.insert(tradingPairs).values({
              ...baseInsert,
              liquidityUsd: '100000',
              depth2pctUsd: '40000',
              spreadBps: 80,
              atrPct: 0.02,
              vol24hUsd: '10000',
              status: 'OK'
            }).onConflictDoUpdate({
              target: [tradingPairs.symbol, tradingPairs.chain],
              set: { lastSeenTs: new Date() }
            });
          }
          console.log(`[discovery] Successfully registered missing pair: ${symbol}/USDC`);
        } catch (e) {
          console.log(`[discovery] Failed to register missing pair ${symbol}/USDC:`, (e as Error).message);
        }
      }
    }
  } catch (e) {
    console.log('[discovery] Error registering missing pairs:', (e as Error).message);
  }
}


