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
import { preparePrehash, sign } from "../server/trading/adapters/definitive/auth";

describe('definitive auth', () => {
  test('prehash includes method path headers and body', () => {
    const ts = '1710000000000';
    const pre = preparePrehash({
      method: 'POST',
      path: '/v2/portfolio/trade/quote',
      timestamp: ts,
      headers: {
        'x-definitive-api-key': 'abc',
        'x-definitive-timestamp': ts,
        'x-extra': 'ignored',
      },
      queryParams: { a: 1, b: 2 },
      body: { z: 2, a: 1 },
    });
    expect(pre).toContain('POST /v2/portfolio/trade/quote?a=1&b=2');
    expect(pre).toContain('x-definitive-api-key:abc');
    expect(pre).toContain('x-definitive-timestamp:' + ts);
    expect(pre.endsWith('\n{"a":1,"z":2}')).toBe(true);
  });

  test('sign strips dpks_ prefix', () => {
    const msg = 'hello world';
    const hex1 = sign(msg, 'dpks_secret');
    const hex2 = sign(msg, 'secret');
    expect(hex1).toEqual(hex2);
  });
});


