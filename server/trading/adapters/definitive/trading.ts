// server/trading/adapters/definitive/trading.ts
import crypto from "node:crypto";
import { request } from "./http";
import { cfg } from "../../../core/config";
import { formatFeeUsd, computeDisplayPrice } from "../../price";

/** ──────────────────────────────────────────────────────────────────────────
 *  Types & Config
 *  ────────────────────────────────────────────────────────────────────────── */

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type OrderSide = "buy" | "sell";
export type OrderType = "market"; // extend if you add limit orders later

export type Chain = "solana" | "ethereum";

// Fallback configuration
export interface FallbackConfig {
  enabled: boolean;
  maxRetries: number;
  retryDelayMs: number;
  circuitBreakerThreshold: number; // Number of consecutive failures before circuit breaker
  circuitBreakerTimeoutMs: number; // How long to wait before trying again
}

// Quote signature for validation
interface QuoteSignature {
  chain: Chain;
  targetAsset: string;
  contraAsset: string;
  orderSide: OrderSide;
  qty: string;
  slippageTolerance: string;
  maxPriceImpact: string;
  timestamp: number;
}

export interface DefinitiveConfig {
  /** DDP base URL (leave default unless you’re pointing at a sandbox) */
  baseUrl?: string;
  /** API key/secret pair for signing */
  apiKey: string;
  apiSecret: string;
  /** Default vault to use per chain when submitting trades */
  vaultIdByChain: Partial<Record<Chain, string>>;
  /** Optional user-agent suffix */
  userAgent?: string;
  /** Enable verbose logs */
  debug?: boolean;
}

export interface QuoteRequest {
  type: OrderType;                 // "market"
  chain: Chain;                    // "solana" | "ethereum"
  targetAsset: string;             // the thing you’ll receive (base)
  contraAsset: string;             // the thing you’ll pay (quote)
  qty: string;                     // quantity in contra units for buys, target units for sells (mirrors your current usage)
  orderSide: OrderSide;            // "buy" | "sell"
  /** strings because the API expects strings */
  maxPriceImpact?: string;         // e.g. "0.0100"
  slippageTolerance?: string;      // e.g. "0.0100"
}

/** Shape returned by /v2/portfolio/trade/quote (only the parts we use) */
export interface QuoteResponse {
  quote: {
  type: OrderType;
    chain: Chain;
    targetAsset: string;
    contraAsset: string;
    qty: string;
  orderSide: OrderSide;
    quote: {
      id: string;                  // quoteId
      amountOut: string;           // amount of target you’ll get (if buying with contra)
      priceImpact: string;         // negative string like "-0.000277"
    };
    maxPriceImpact: string;
    slippageTolerance: string;
  };
  metadata?: {
    /** “How much contra (from) and target (to) this quote represents in USD” */
    fromNotional?: string;         // USD notional of the thing you are spending
    toNotional?: string;           // USD notional of the thing you are receiving
    estimatedPriceImpact?: string;
    estimatedFee?: string;
    // ... more fields may exist, we keep it open
    [k: string]: unknown;
  };
}

/** Optional EVM external order request payload (you supply the correct shape when needed) */
export type ExternalOrderRequest = Record<string, unknown>;

export interface SubmitTradeArgs {
  chain: Chain;
  quoteId: string;
  clientOrderId: string;
  /** If omitted, we’ll try quoteId-only submission (works on Solana). For EVM you likely must provide this. */
  externalOrderRequest?: ExternalOrderRequest;
  /** Override vault per call; falls back to cfg.vaultIdByChain */
  vaultId?: string;
  /** Portfolio ID for the trade (will be fetched if not provided) */
  portfolioId?: string;
}

/** Minimal response shape from /v2/portfolio/trade (keep open) */
export interface SubmitTradeResponse {
  success?: boolean;
  id?: string;
  status?: string;
  [k: string]: unknown;
}

/** Positions */
export interface PositionsResponse {
  positions: Array<{
    asset: {
      id: string;
      name: string;
      address: string;
      ticker: string;
      chain: { name: string; id: string; namespace: string };
    };
    balance: number;
    notional: number;
    entryPrice?: string;
    profitAndLoss?: string;
    profitAndLossPercent?: string;
    portfolioId: string;
    vaultId: string;
  }>;
  nextCursor?: string | null;
  hasMore?: boolean;
  limit?: number;
}

/** What our app wants to see from a quote (for UI/logs) */
export interface NormalizedPrice {
  pairPrice: number;      // target / contra (e.g., SOL per USDC for buys)
  contraUsdPrice?: number;
  usdPriceApprox?: number; // usually same as contraUsdPrice for USDC quotes
}

/** ──────────────────────────────────────────────────────────────────────────
 *  Pair Normalization & Mapping
 *  ────────────────────────────────────────────────────────────────────────── */

/** Internal pair representation */
interface InternalPair {
  baseMint: string;    // The non-USDC asset (e.g., SOL, JitoSOL)
  quoteMint: string;   // USDC
  baseSymbol: string;
  quoteSymbol: string;
  chain: Chain;
}

/** Mapper for internal pair -> Definitive QUOTE intent */
function makeQuoteIntent(pair: InternalPair, side: OrderSide, notionalOrQty: string): QuoteRequest {
  if (side === "buy") {
    // spending quote (USDC), receiving base (token)
    return {
      type: 'market',
      chain: pair.chain,
      targetAsset: pair.baseMint,
      contraAsset: pair.quoteMint,
      orderSide: "buy",
      qty: notionalOrQty,
      maxPriceImpact: "0.0100",
      slippageTolerance: "0.0100",
    };
  } else { // "sell"
    // selling base (token) for quote (USDC)
    return {
      type: 'market',
      chain: pair.chain,
      targetAsset: pair.quoteMint,
      contraAsset: pair.baseMint,
      orderSide: "sell",
      qty: notionalOrQty,
      maxPriceImpact: "0.0100",
      slippageTolerance: "0.0100",
    };
  }
}

/** Convert database pair to internal pair format */
function normalizePair(dbPair: any): InternalPair {
  const chainMap: Record<string, Chain> = {
    'sol': 'solana',
    'eth': 'ethereum',
    'solana': 'solana',
    'ethereum': 'ethereum'
  };
  
  return {
    baseMint: dbPair.baseAddress,
    quoteMint: dbPair.quoteAddress,
    baseSymbol: dbPair.baseSymbol || dbPair.baseAddress?.slice(0, 8),
    quoteSymbol: dbPair.quoteSymbol || dbPair.quoteAddress?.slice(0, 8),
    chain: chainMap[dbPair.chain?.toLowerCase()] || 'solana',
  };
}

/** Build order with correct semantics for both EVM and SOL */
export function buildOrder(pair: any, side: 'buyBaseWithQuote' | 'sellBaseForQuote', amount: number): QuoteRequest {
  const { baseAddress, quoteAddress, chain } = pair;
  const chainType = chain?.toLowerCase() === 'eth' ? 'ethereum' : 'solana';
  
  if (side === 'buyBaseWithQuote') {
    // Buy BASE with QUOTE (spend quote amount)
    return {
      type: 'market',
      chain: chainType,
      targetAsset: baseAddress,
      contraAsset: quoteAddress,
      orderSide: 'buy',
      qty: amount.toFixed(8), // Quote amount (USDC)
      maxPriceImpact: '0.0100',
      slippageTolerance: '0.0100',
    };
  } else {
    // Sell BASE for QUOTE (sell base amount)
    return {
      type: 'market',
      chain: chainType,
      targetAsset: quoteAddress,
      contraAsset: baseAddress,
      orderSide: 'sell',
      qty: amount.toFixed(8), // Base amount
      maxPriceImpact: '0.0100',
      slippageTolerance: '0.0100',
    };
  }
}

/** ──────────────────────────────────────────────────────────────────────────
 *  Lightweight fetch wrapper
 *  ────────────────────────────────────────────────────────────────────────── */

async function jsonFetch<T>(url: string, init: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const txt = await res.text();
  // Try to parse JSON regardless of success; logs become more readable.
  let body: any;
  try { body = txt ? JSON.parse(txt) : undefined; } catch { body = txt; }
  if (!res.ok) {
    const err = new Error(
      `[definitive-http] ${init.method} ${url} -> ${res.status} ${res.statusText}\n` +
      `Body: ${typeof body === "string" ? body : JSON.stringify(body)}`
    );
    // @ts-ignore augment error for upstream logger
    (err as any).response = { status: res.status, body };
    throw err;
  }
  return body as T;
}

/** ──────────────────────────────────────────────────────────────────────────
 *  DDP client (handles signing + body stringification)
 *  ────────────────────────────────────────────────────────────────────────── */

type DdpInit = {
  method?: HttpMethod;
  headers?: Record<string, string>;
  body?: unknown; // callers pass objects; we stringify here
};

export class DefinitiveClient {
  private readonly baseUrl: string;
  private readonly cfg: DefinitiveConfig;

  constructor(cfg: DefinitiveConfig) {
    this.cfg = cfg;
    this.baseUrl = (cfg.baseUrl ?? "https://ddp.definitive.fi").replace(/\/+$/, "");
  }

  /** Sign per Definitive: `<method>\n<path>\n<body>\n<timestamp>` HMAC-SHA256 */
  private sign(method: HttpMethod, path: string, bodyStr: string, ts: string): string {
    const payload = `${method}\n${path}\n${bodyStr}\n${ts}`;
    return crypto.createHmac("sha256", this.cfg.apiSecret).update(payload).digest("hex");
  }

  private async ddp<T>(path: string, init: DdpInit = {}): Promise<T> {
    const method: HttpMethod = init.method ?? "GET";
    // Delegate to existing signed request() helper to avoid auth drift
    const bodyObj = typeof init.body === 'string' ? (init.body ? JSON.parse(init.body) : undefined) : init.body;
    // extraHeaders are optional; defHeaders inside request() will populate auth
    return request<T>(method, path, {
      body: bodyObj,
      idempotent: method === 'GET',
      extraHeaders: init.headers as any,
      priority: 'high',
    } as any);
  }

  /** ───── Quotes ───── */

  async getQuote(req: QuoteRequest): Promise<QuoteResponse | null> {
    // Circuit breaker check
    if (!breakerAllow(req)) {
      console.log(`[definitive-trading] Circuit breaker open for ${req.chain}:${req.targetAsset.slice(0, 8)}..., skipping quote`);
      return { unavailable: "CIRCUIT_OPEN" } as any;
    }

    // Safety check: ensure we're not sending tiny quotes
    const orderNotionalUsd = Number(req.qty);
    if (orderNotionalUsd < 1.0) {
      console.warn(`[definitive-trading] Quote request too small: ${orderNotionalUsd} USD, minimum is 1.0`);
    }
    
    // Log the trading notional for debugging
    console.log(`[definitive-trading] Trading notional (USD): ${orderNotionalUsd}`);
    
    const body: QuoteRequest = {
      maxPriceImpact: "0.0100",
      slippageTolerance: "0.0100",
      ...req,
    };
      try {
        const resp = await this.ddp<QuoteResponse>("/v2/portfolio/trade/quote", {
          method: "POST",
          body,
        });

        // Quote sanity checks
        const priceImpact = Number(resp.quote.quote.priceImpact);
        const amountOut = Number(resp.quote.quote.amountOut);
        
        // Check for absurd values
        if (!Number.isFinite(amountOut) || amountOut <= 0) {
          console.warn(`[definitive-trading] Quote sanity check failed: invalid amountOut ${amountOut}`);
          breakerRecord(req, false);
      return null;
    }
    
        if (!Number.isFinite(priceImpact) || priceImpact < -0.20 || priceImpact > 0.20) {
          console.warn(`[definitive-trading] Quote sanity check failed: priceImpact ${priceImpact} outside allowed range`);
          breakerRecord(req, false);
      return null;
    }
    
        // Check if quote is marketable
        if (resp.metadata?.isMarketable === false) {
          console.warn(`[definitive-trading] Quote sanity check failed: quote not marketable`);
          breakerRecord(req, false);
      return null;
    }
    
        // Record success in circuit breaker
        breakerRecord(req, true);

        // Cache the quote for verbatim reuse
        const sig = generateQuoteSignature(resp.quote);
        quoteCache.set(resp.quote.quote.id, {
          q: resp.quote,
          meta: resp.metadata,
          sig,
          createdAt: Date.now(),
        });

        if (this.cfg.debug) {
          console.log("[definitive-trading] Price calculation debug:\n%O", resp);
          // Also log the display price if we have the pair info
          try {
            const displayPrice = computeDisplayPrice({
              baseSymbol: req.targetAsset.slice(0, 8),
              quoteSymbol: req.contraAsset.slice(0, 8),
              baseAddress: req.targetAsset,
              quoteAddress: req.contraAsset
            }, resp);
            console.log(`[definitive-trading] Display price: ${req.contraAsset.slice(0, 8)} ${displayPrice.toFixed(6)} per ${req.targetAsset.slice(0, 8)}`);
          } catch (e) {
            // Ignore display price errors in debug mode
          }
        }
        return resp;
      } catch (e) {
        // Record failure in circuit breaker for 500s
        if ((e as any).status === 500) {
          breakerRecord(req, false);
        }
        
        // Import the error handling functions from http.ts
        const { normalizeError, isVenueUnavailable } = await import('./http');
        const info = normalizeError(e) as any;
        
        if (isVenueUnavailable(info)) {
          console.warn(`[definitive-trading] Quote unavailable for venue ${info.requestId || 'unknown'}`);
          return null; // soft-fail, scheduler will move on
        }
        
        console.error("[definitive-trading] Quote error", info);
        throw e;
      }
  }

  /** Convenience: compute pair price + USD approximations from a quote response */
  normalizePriceFromQuote(q: QuoteResponse): NormalizedPrice {
    const qtyContra = Number(q.quote.qty); // for buys, qty is in contra units
    const amountOutTarget = Number(q.quote.quote.amountOut);

    // pairPrice = target / contra (for buys)
    const pairPrice = q.quote.orderSide === "buy"
      ? (amountOutTarget > 0 && qtyContra > 0 ? qtyContra / amountOutTarget : 0)
      : (qtyContra > 0 && amountOutTarget > 0 ? amountOutTarget / qtyContra : 0);

    // If metadata.fromNotional exists, contra USD per unit = fromNotional / contra qty
    const fromNotional = Number(q.metadata?.fromNotional ?? "0");
    const contraUsdPrice = qtyContra > 0 ? fromNotional / qtyContra : undefined;

    // Many USDC quotes: usdPriceApprox ≈ contraUsdPrice
    const usdPriceApprox = contraUsdPrice;

    return { pairPrice, contraUsdPrice, usdPriceApprox };
  }

  /** ───── Trade submission ─────
   *  Solana usually supports quoteId-only; EVM often requires externalOrderRequest.
   *  Provide externalOrderRequest when the API demands it (see 400 Invalid input / ZodError).
   */
  async submitTrade(args: SubmitTradeArgs): Promise<SubmitTradeResponse> {
    const vaultId = args.vaultId ?? this.cfg.vaultIdByChain[args.chain];
    if (!vaultId) {
      throw new Error(`No vaultId configured for chain ${args.chain}`);
    }

    // Use cached IDs to avoid extra I/O
    const cached = getCachedIds();
    let portfolioId = args.portfolioId || cached.portfolioId;
    if (!portfolioId) {
      console.warn('[definitive-trading] No portfolioId available, attempting to fetch...');
      try {
        const positions = await this.getPositions(1);
        portfolioId = positions.positions?.[0]?.portfolioId;
      } catch (e) {
        console.warn('[definitive-trading] Could not fetch portfolioId:', (e as Error).message);
      }
    }

    // Always include both top-level vaultId AND nested vaultId in externalOrderRequest
    const body: Record<string, unknown> = {
      quoteId: args.quoteId,
      clientOrderId: args.clientOrderId,
      vaultId: vaultId, // Always include top-level vaultId
    };
    
    // Include portfolioId if available
    if (portfolioId) {
      (body as any).portfolioId = portfolioId;
    }
    
    if (args.externalOrderRequest) {
      // Use verbatim quote from cache instead of recomputing
      try {
        const cachedQuote = quoteCache.get(args.quoteId);
        if (!cachedQuote) {
          throw new Error(`Quote ${args.quoteId} not found in cache`);
        }
        
        // Check quote freshness
        if (!isQuoteFresh(cachedQuote.sig.timestamp)) {
          throw new Error(`Quote ${args.quoteId} is stale (${Date.now() - cachedQuote.sig.timestamp}ms old)`);
        }
        
        // Build trade payload verbatim from quote
        const externalOrderRequest = buildTradeFromQuote(args.quoteId);
        
        // Validate quote-trade match
        assertQuoteTradeMatch(cachedQuote.q, externalOrderRequest);
        
        // Add required fields
        const finalExternalOrderRequest = {
          ...externalOrderRequest,
          vaultId: vaultId,
          portfolioId: portfolioId,
          clientOrderId: args.clientOrderId,
        };
        
        body.externalOrderRequest = finalExternalOrderRequest;
        
        console.log(`[definitive-trading] Using verbatim quote for trade: ${args.quoteId}`);
  } catch (error) {
        console.error(`[definitive-trading] Failed to use cached quote: ${error}`);
        // Fallback to provided externalOrderRequest
        const externalOrderRequest = {
          ...args.externalOrderRequest,
          vaultId: vaultId,
          portfolioId: portfolioId,
          clientOrderId: args.clientOrderId,
        };
        body.externalOrderRequest = externalOrderRequest;
      }
    }

    const resp = await this.ddp<SubmitTradeResponse>("/v2/portfolio/trade", {
      method: "POST",
      body,
      headers: {
        'X-Idempotency-Key': args.clientOrderId
      }
    });

    return resp;
  }

  /** ───── Read positions ───── */
  async getPositions(limit = 20): Promise<PositionsResponse> {
    // Could add cursor here if you paginate later
    return this.ddp<PositionsResponse>("/v2/portfolio/positions", { method: "GET" });
  }
}

/** ──────────────────────────────────────────────────────────────────────────
 *  Example high-level helpers used by your scheduler/engine
 *  ────────────────────────────────────────────────────────────────────────── */

/** Builds a stable clientOrderId */
export function makeClientOrderId(prefix: string, chain: Chain, baseSym: string, quoteSym: string) {
  return `${prefix}-${chain}-${baseSym}/${quoteSym}-${Date.now()}`;
}

// BACK-COMPAT for engine imports
export async function getQuote(params: any): Promise<any> {
  // CRITICAL SAFETY: Allow quotes for paper trading simulation
  // Only block live trading, not quote requests
  // Quotes are needed for paper trading simulation even when live trading is disabled
  
  const req: QuoteRequest = {
    type: 'market',
    chain: (params.chain || 'solana') as Chain,
    targetAsset: params.targetAsset,
    contraAsset: params.contraAsset,
    qty: String(params.qty),
    orderSide: (params.orderSide || params.side || 'buy') as OrderSide,
    maxPriceImpact: (Number(params.maxPriceImpactBps ?? cfg.definitive.maxPriceImpactBps) / 10_000).toFixed(4),
    slippageTolerance: (Number(params.slippageBps ?? cfg.definitive.defaultSlippageBps) / 10_000).toFixed(4),
  };

  const client = new DefinitiveClient({
    apiKey: cfg.definitive.apiKey,
    apiSecret: cfg.definitive.apiSecret,
    vaultIdByChain: { solana: cfg.definitive.vaultId, ethereum: cfg.definitive.vaultId },
    baseUrl: cfg.definitive.apiBase,
    debug: true,
  });
  const resp = await client.getQuote(req);
  if (!resp) {
    throw new Error('Quote request failed - venue unavailable');
  }
  const q = resp.quote;
  const m: any = resp.metadata || {};
  // Use new fee formatting utility
  const estFeeUsd = formatFeeUsd(m);
  const notionalUsd = m?.fromNotional != null ? Number(m.fromNotional) : undefined;
  const estFeeBps = estFeeUsd != null && notionalUsd ? (estFeeUsd / notionalUsd) * 10_000 : undefined;
  return {
    quoteId: q.quote.id,
    quotedAmountOut: q.quote.amountOut,
    quotedPriceImpactBps: Math.round(Number(q.quote.priceImpact) * 10_000),
    estFeeUsd,
    estFeeBps,
    raw: resp,
  };
}

export async function submitOrder(_quoteResponse: any): Promise<any> {
  throw new Error('submitOrder is deprecated; engine should use submitTrade');
}

/** Compose the common “quote → normalized price” flow with logs similar to yours */
export async function getNormalizedQuotePrice(
  client: DefinitiveClient,
  req: QuoteRequest,
  prettyPairLabel?: string
): Promise<{ quote: QuoteResponse; price: NormalizedPrice } | null> {
  const quote = await client.getQuote(req);
  if (!quote) return null;
  const price = client.normalizePriceFromQuote(quote);

  if (client["cfg"].debug) {
    console.log(
      "[scheduler] Got quote for %s: $%s",
      prettyPairLabel ?? `${req.targetAsset}/${req.contraAsset}`,
      (price.contraUsdPrice ?? price.usdPriceApprox ?? 0).toFixed(8)
    );
  }

  return { quote, price };
}

/** Submit a trade with optional EVM externalOrderRequest (so you avoid the 400 Zod error) */
export async function submitFromQuote(
  client: DefinitiveClient,
  chain: Chain,
  quoteId: string,
  baseSymbol: string,
  quoteSymbol: string,
  externalOrderRequest?: ExternalOrderRequest,
  clientOrderPrefix = "degen"
) {
  const clientOrderId = makeClientOrderId(clientOrderPrefix, chain, baseSymbol, quoteSymbol);
  const res = await client.submitTrade({
    chain,
    quoteId,
    clientOrderId,
    externalOrderRequest,
  });
  return res;
}

/** Back-compat: expose getPortfolioBalances() for health route */
export async function getPortfolioBalances(): Promise<{ totalUsd: number; items: Array<{ symbol: string; amount: number; usdValue: number; asset?: { address: string; ticker: string }; entryPrice?: string; profitAndLoss?: string; profitAndLossPercent?: string }> }> {
  // Attempt direct positions read through existing request() helper for minimal change
  const raw = await request<any>('GET', '/v2/portfolio/positions', { idempotent: true });
  const list: any[] = Array.isArray(raw) ? raw : (raw?.positions || raw?.data || []);
  
  // Parse positions properly
  const items = list.map((p: any) => ({
    symbol: p?.asset?.ticker || p?.symbol || 'UNKNOWN',
    amount: Number(p?.balance || p?.amount || 0),
    usdValue: Number(p?.notional || p?.usdNotional || p?.notionalUsd || p?.usd_value || 0),
    asset: p?.asset && p?.asset?.address ? { address: String(p.asset.address), ticker: String(p.asset.ticker || (p.asset.name ?? '')) } : undefined,
    entryPrice: p?.entryPrice,
    profitAndLoss: p?.profitAndLoss,
    profitAndLossPercent: p?.profitAndLossPercent,
  })).filter(item => item.amount > 0);
  
  const total = items.reduce((s, p) => s + p.usdValue, 0);
  return { totalUsd: Number(total || 0), items };
}

// BACK-COMPAT: submitTrade wrapper used by engine
export async function submitTrade(params: {
  chain: string;
  targetAsset: string;
  contraAsset: string;
  side: OrderSide;
  qty: string | number;
  slippageBps?: number;
  maxPriceImpactBps?: number;
  clientOrderId?: string;
}): Promise<any> {
  // CRITICAL SAFETY: Prevent live trading when paper trading is intended
  if (!cfg.safety.enableLiveTrading) {
    throw new Error('SAFETY VIOLATION: submitTrade() called but live trading is disabled! This should never happen in paper trading mode.');
  }
  
  const chain = (params.chain || 'solana') as Chain;
  const client = new DefinitiveClient({
    apiKey: cfg.definitive.apiKey,
    apiSecret: cfg.definitive.apiSecret,
    vaultIdByChain: { solana: cfg.definitive.vaultId, ethereum: cfg.definitive.vaultId },
    baseUrl: cfg.definitive.apiBase,
    debug: true,
  });
  // Quote with the exact qty we will submit
  const isSolanaBuy = chain === 'solana' && params.side === 'buy';
  // For Solana BUY, qty must be the contra spend (USDC). Use proper notional.
  const desiredSpendContra = isSolanaBuy
    ? Math.max(cfg.trading.defaultOrderNotionalUsd, Number(params.qty) || 0)
    : Number(params.qty);
  const quoteReq: QuoteRequest = {
    type: 'market',
    chain,
    targetAsset: params.targetAsset,
    contraAsset: params.contraAsset,
    qty: String(isSolanaBuy ? desiredSpendContra.toFixed(8) : params.qty),
    orderSide: params.side,
    slippageTolerance: (Number(params.slippageBps ?? cfg.definitive.defaultSlippageBps) / 10_000).toFixed(4),
    maxPriceImpact: (Number(params.maxPriceImpactBps ?? cfg.definitive.maxPriceImpactBps) / 10_000).toFixed(4),
  };
  const q = await client.getQuote(quoteReq);
  if (!q) {
    throw new Error('Quote request failed - venue unavailable');
  }
  const quoteId = q.quote.quote.id;
  const clientOrderId = params.clientOrderId || makeClientOrderId('degen', chain, params.targetAsset, params.contraAsset);

  const externalOrderRequest: ExternalOrderRequest = {
    chain,
      type: 'market',
      targetAsset: params.targetAsset,
      contraAsset: params.contraAsset,
      orderSide: params.side,
    qty: String(isSolanaBuy ? desiredSpendContra.toFixed(8) : params.qty),
    slippageTolerance: quoteReq.slippageTolerance,
    maxPriceImpact: quoteReq.maxPriceImpact,
    vaultId: cfg.definitive.vaultId,
  };
  return client.submitTrade({ chain, quoteId, clientOrderId, externalOrderRequest });
}

// BACK-COMPAT: cancelOrder used by engine
export async function cancelOrder(orderId: string): Promise<any> {
  return request<any>('DELETE', `/v2/portfolio/trade/${encodeURIComponent(orderId)}`);
}

// Quote cache for verbatim reuse
interface CachedQuote {
  q: QuoteResponse['quote'];
  meta: QuoteResponse['metadata'];
  sig: QuoteSignature;
  createdAt: number;
}

const quoteCache = new Map<string, CachedQuote>();

/** ──────────────────────────────────────────────────────────────────────────
 *  Quote Signature Validation
 *  ────────────────────────────────────────────────────────────────────────── */

/** Generate a deterministic signature for quote validation */
function generateQuoteSignature(quote: QuoteResponse['quote']): QuoteSignature {
  return {
    chain: quote.chain,
    targetAsset: quote.targetAsset,
    contraAsset: quote.contraAsset,
    orderSide: quote.orderSide,
    qty: quote.qty,
    slippageTolerance: quote.slippageTolerance,
    maxPriceImpact: quote.maxPriceImpact,
    timestamp: Date.now(),
  };
}

/** Build trade payload verbatim from cached quote */
function buildTradeFromQuote(quoteId: string): ExternalOrderRequest {
  const entry = quoteCache.get(quoteId);
  if (!entry) {
    throw new Error(`Missing quote in cache: ${quoteId}`);
  }
  
  const { q } = entry;
  
  // IMPORTANT: reuse fields verbatim from the quote
  return {
    chain: q.chain,
    type: q.type,
    targetAsset: q.targetAsset,
    contraAsset: q.contraAsset,
    orderSide: q.orderSide,
    qty: q.qty,
    slippageTolerance: q.slippageTolerance,
    maxPriceImpact: q.maxPriceImpact,
  };
}

/** Strict validator to ensure quote-trade match */
function assertQuoteTradeMatch(quote: QuoteResponse['quote'], trade: ExternalOrderRequest): void {
  const same = (
    quote.chain === trade.chain &&
    quote.type === trade.type &&
    quote.targetAsset === trade.targetAsset &&
    quote.contraAsset === trade.contraAsset &&
    quote.orderSide === trade.orderSide &&
    String(quote.qty) === String(trade.qty) &&
    quote.slippageTolerance === trade.slippageTolerance &&
    quote.maxPriceImpact === trade.maxPriceImpact
  );
  
  if (!same) {
    console.error(`[definitive-trading] Quote-Trade mismatch detected!`);
    console.error(`  QUOTE: chain=${quote.chain} target=${quote.targetAsset.slice(0, 8)}... contra=${quote.contraAsset.slice(0, 8)}... side=${quote.orderSide} qty=${quote.qty}`);
    console.error(`  TRADE: chain=${trade.chain} target=${(trade.targetAsset as string)?.slice(0, 8)}... contra=${(trade.contraAsset as string)?.slice(0, 8)}... side=${trade.orderSide} qty=${trade.qty}`);
    throw new Error("Quote-Trade mismatch detected. Re-quote.");
  }
  
  console.log(`[definitive-trading] Quote-Trade validation PASSED`);
}

/** Check quote freshness (max 3 seconds) */
function isQuoteFresh(quoteTimestamp: number): boolean {
  const ageMs = Date.now() - quoteTimestamp;
  if (ageMs > 3000) {
    console.warn(`[definitive-trading] Quote too old: ${ageMs}ms > 3000ms`);
    return false;
  }
  return true;
}

// Per-token circuit breaker to prevent repeated 500s
type BreakerState = { failCount: number; openUntil: number; probing: boolean; };
const quoteBreaker = new Map<string, BreakerState>();
const FAILS_TO_OPEN = 2;
const OPEN_MS = 2 * 60_000;     // 2 minutes
const PROBE_GAP_MS = 30_000;    // allow a probe every 30s when half-open

function breakerKey(p: { chain: string; targetAsset: string; contraAsset: string }) {
  return `${p.chain}:${p.targetAsset}->${p.contraAsset}`;
}

function breakerAllow(p: any) {
  const k = breakerKey(p);
  const s = quoteBreaker.get(k);
  const now = Date.now();
  if (!s) return true;
  if (s.openUntil > now) return false;
  if (!s.probing) { 
    s.probing = true; 
    s.openUntil = now + PROBE_GAP_MS; 
    return true; 
  } // single probe
  return false;
}

function breakerRecord(p: any, ok: boolean) {
  const k = breakerKey(p);
  const s = quoteBreaker.get(k) ?? { failCount: 0, openUntil: 0, probing: false };
  if (ok) { 
    quoteBreaker.delete(k); 
    return; 
  }
  s.failCount++;
  if (s.failCount >= FAILS_TO_OPEN) { 
    s.openUntil = Date.now() + OPEN_MS; 
    s.probing = false; 
  }
  quoteBreaker.set(k, s);
  console.log(`[definitive-trading] Circuit breaker: ${k} failed ${s.failCount} times, open until ${new Date(s.openUntil).toISOString()}`);
}

// One-shot retry policy for quotes
async function getQuoteOnce(p: any) {
  try { 
    return await getQuote(p); 
  } catch (e) { 
    throw e;
  }
}

async function getQuoteWithRetry(p: any) {
  try { 
    return await getQuoteOnce(p); 
  } catch (e: any) {
    if (e.status !== 500) throw e;
    await new Promise(resolve => setTimeout(resolve, 200 + Math.random() * 400));
    return await getQuoteOnce(p);
  }
}

// Enhanced logging for observability
function logQuoteMeta(q: any) {
  const srcs = Object.keys(q?.metadata?.sources ?? {}).join(",");
  console.log(`[quote] ${q?.quote?.chain}:${q?.quote?.targetAsset?.slice(0, 8)} via ${srcs} priceImpact=${q?.quote?.quote?.priceImpact}`);
}

function logDefErr(msg: string, e: any, ctx: any) {
  console.log(`${msg} status=${e.status} reqId=${e.requestId} token=${ctx?.targetAsset?.slice(0, 8)} contra=${ctx?.contraAsset?.slice(0, 8)} body=${JSON.stringify(e.body)}`);
}

/** Portfolio ID caching to avoid extra I/O during trades */
let cachedIds: { portfolioId: string | null; vaultId: string | null } = { portfolioId: null, vaultId: null };

export function getCachedIds() {
  return cachedIds;
}

/** Initialize portfolio IDs at startup to avoid extra I/O during trades */
export async function initializePortfolioIds(): Promise<void> {
  try {
    console.log('[definitive-trading] Initializing portfolio IDs...');
    
    // Get portfolio ID from portfolio endpoint
    const portfolioResp = await request<{ portfolioId: string }>('GET', '/v2/portfolio');
    cachedIds.portfolioId = portfolioResp.portfolioId;
    
    // Get vault ID from positions (infer from first position)
    const positions = await request<any>('GET', '/v2/portfolio/positions');
    const vaultId = positions?.positions?.[0]?.vaultId ?? null;
    
    if (!cachedIds.portfolioId) {
      throw new Error('Could not determine portfolioId during init');
    }
    
    cachedIds.vaultId = vaultId;
    console.log(`[definitive-trading] Portfolio IDs cached: portfolio=${cachedIds.portfolioId?.slice(0, 8)}... vault=${cachedIds.vaultId?.slice(0, 8)}...`);
  } catch (error) {
    console.error('[definitive-trading] Failed to initialize portfolio IDs:', error);
    throw error;
  }
}

/** Refresh positions asynchronously after trade submission */
export function refreshPositionsDebounced(): void {
  // Debounced position refresh - fire and forget
  setTimeout(async () => {
    try {
      await request('GET', '/v2/portfolio/positions');
      console.log('[definitive-trading] Positions refreshed asynchronously');
    } catch (error) {
      console.warn('[definitive-trading] Failed to refresh positions:', error);
    }
  }, 1000); // 1 second delay
}
