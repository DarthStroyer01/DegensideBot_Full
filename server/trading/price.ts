// trading/price.ts
type QuoteLike = {
  metadata?: {
    price?: string;
    fromNotional?: string;
    toNotional?: string;
  };
  quote?: {
    // "sellAmount" and "buyAmount" live in metadata in your logs — keep both fallbacks
    amountOut?: string;
  };
  // some payloads put these here:
  metadataSellAmount?: string;
  metadataBuyAmount?: string;
};

export function extractQuotedPrice(payload: any): number {
  // Accept multiple shapes
  const meta =
    payload?.metadata ??
    payload?.data?.metadata ??
    (("toNotional" in (payload ?? {})) ? payload : undefined);

  // If someone passed just the inner "quote", we can't compute price – fail loudly
  if (!meta) {
    throw new Error(`extractQuotedPrice(): expected whole payload or metadata; got keys=${Object.keys(payload ?? {})}`);
  }

  const priceStr = meta.price;
  if (priceStr) {
    const p = Number(priceStr);
    if (Number.isFinite(p) && p > 0) return p;
  }

  const fromN = Number(meta.fromNotional);
  const sell = Number(meta.sellAmount);
  if (fromN > 0 && sell > 0) return fromN / sell;

  const toN = Number(meta.toNotional);
  const buy = Number(meta.buyAmount);
  if (toN > 0 && buy > 0) return toN / buy;

  throw new Error(`extractQuotedPrice(): missing fields in metadata: ${JSON.stringify({
    price: meta.price, fromNotional: meta.fromNotional, toNotional: meta.toNotional,
    sellAmount: meta.sellAmount, buyAmount: meta.buyAmount
  })}`);
}

/**
 * Compute display price in quote per 1 base (e.g., USDC per 1 SOL)
 * Definitive gives target/contra in metadata.price, but we want quote per 1 base
 */
export function computeDisplayPrice(pair: { baseSymbol: string; quoteSymbol: string; baseAddress?: string; quoteAddress?: string }, quoteResp: any): number {
  // Definitive gives target/contra in metadata.price
  // Our convention: show quote per 1 base (B per A)
  const p = Number(quoteResp?.metadata?.price);
  if (!Number.isFinite(p) || p <= 0) {
    throw new Error("Bad price from metadata");
  }

  const baseAddress = pair.baseAddress;
  const quoteAddress = pair.quoteAddress;
  const targetMint = quoteResp?.quote?.targetAsset;
  const contraMint = quoteResp?.quote?.contraAsset;

  // If target == base, price is A per B; invert to B per A.
  // If target == quote, price is B per A already; use as is.
  if (targetMint === baseAddress) return 1 / p;
  if (contraMint === baseAddress) return p;

  // Fallback: compute from notionals if mapping is weird
  const toN = Number(quoteResp?.metadata?.toNotional);
  const buy = Number(quoteResp?.metadata?.buyAmount);
  const fromN = Number(quoteResp?.metadata?.fromNotional);
  const sell = Number(quoteResp?.metadata?.sellAmount);

  // quote per 1 base
  if (targetMint === baseAddress && buy > 0 && fromN > 0) return fromN / buy;
  if (contraMint === baseAddress && sell > 0 && toN > 0) return toN / sell;

  throw new Error("Cannot map price orientation");
}

export function formatFeeUsd(meta: any, feeToken?: { priceUsd?: number }) {
  const usd = Number(meta?.estimatedFeeNotional);
  if (Number.isFinite(usd)) return usd;
  const raw = Number(meta?.estimatedFee);
  if (Number.isFinite(raw)) {
    // API values in your logs look already decimal-scaled; do NOT divide by 10**decimals again.
    return feeToken?.priceUsd ? raw * feeToken.priceUsd : undefined;
  }
  return undefined;
}
