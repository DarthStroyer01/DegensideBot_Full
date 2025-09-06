import { env } from "../../core/config";

export interface JupiterQuote {
  outAmount: string;
  priceImpactPct: number;
  routePlan: any[];
  timeTaken: number;
}

export async function getQuote(baseMint: string, quoteMint: string, amountIn: number, maxSlippageBps = 50): Promise<{ outAmount: number; priceImpactBps: number; route: any; deadline: number; }> {
  const url = new URL(`${env.JUPITER_BASE}/quote`);
  url.searchParams.set('inputMint', baseMint);
  url.searchParams.set('outputMint', quoteMint);
  url.searchParams.set('amount', String(amountIn));
  url.searchParams.set('slippageBps', String(maxSlippageBps));
  const res = await fetch(url);
  if (!res.ok) throw new Error('Jupiter quote failed');
  const data = await res.json() as JupiterQuote;
  return {
    outAmount: Number(data.outAmount),
    priceImpactBps: Math.round((data.priceImpactPct ?? 0) * 10_000),
    route: data.routePlan,
    deadline: Date.now() + 60_000,
  };
}


