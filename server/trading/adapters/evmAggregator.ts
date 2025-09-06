import { env } from "../../core/config";

export async function getQuoteEvm(chain: 'ETH'|'BASE'|'BSC'|'ARBITRUM'|'POLY', sellToken: string, buyToken: string, amount: string, maxSlippageBps = 50): Promise<{ outAmount: number; priceImpactBps: number; deadline: number; route: any; }> {
  // Using 0x API as example
  const base = 'https://api.0x.org';
  const url = new URL(`${base}/swap/v1/quote`);
  url.searchParams.set('sellToken', sellToken);
  url.searchParams.set('buyToken', buyToken);
  url.searchParams.set('sellAmount', amount);
  url.searchParams.set('slippageBps', String(maxSlippageBps));
  const res = await fetch(url);
  if (!res.ok) throw new Error('0x quote failed');
  const data = await res.json();
  return {
    outAmount: Number(data.buyAmount ?? 0),
    priceImpactBps: Math.round(Number(data.estimatedPriceImpact ?? 0) * 100),
    deadline: Date.now() + 60_000,
    route: data.sources,
  };
}


