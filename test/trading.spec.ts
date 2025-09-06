jest.mock('../server/core/config', () => ({
  cfg: {
    definitive: {
      apiBase: 'https://ddp.definitive.fi',
      apiKey: 'test_key',
      apiSecret: 'dpks_test_secret',
      defaultChain: 'solana',
      enableDegenMode: true,
      defaultSlippageBps: 100,
      maxPriceImpactBps: 100,
      solMaxPriorityFeeLamports: 0,
      timeoutMs: 8000,
    },
    datasource: 'MOCK',
    safety: { enableLiveTrading: false },
  }
}));
import { getQuote } from "../server/trading/adapters/definitive/trading";

jest.mock('../server/trading/adapters/definitive/http', () => {
  return {
    request: async (_m: string, _p: string, _o?: any) => ({ quoteId: 'q1', outAmount: '100', priceImpactBps: 25, feeUsd: 0.1 }),
  };
});

describe('trading adapter', () => {
  test('quote happy path', async () => {
    const q = await getQuote({
      type: 'market',
      chain: 'solana',
      targetAsset: 'So1111',
      contraAsset: 'USDC',
      qty: '1000',
      orderSide: 'buy',
      slippageBps: 100,
    });
    expect(q.quoteId).toBe('q1');
    expect(Number(q.quotedPriceImpactBps)).toBeGreaterThanOrEqual(0);
  });
});


