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
    datasource: 'REAL',
    safety: { enableLiveTrading: false },
  }
}));
import { tickEngine } from "../server/trading/engine";
import { bus } from "../server/core/events";

jest.mock('../server/trading/adapters/definitive/trading', () => ({
  getQuote: async () => ({ quoteId: 'q1', quotedAmountOut: '10', quotedPriceImpactBps: 10, raw: {} }),
  submitOrder: async () => ({ orderId: 'o1' }),
}));
jest.mock('../server/db/drizzle', () => ({
  db: {
    select: jest.fn(() => ({
      from: () => ({
        where: () => ({ limit: () => ([{ chain: 'SOL', baseAddress: 'MintA', quoteAddress: 'MintB' }]) })
      })
    })),
    insert: { values: jest.fn().mockReturnThis() },
  }
}));
jest.mock('../server/trading/paper', () => ({ maybeFill: () => undefined }));

describe('engine', () => {
  test('emits simulated event in dry-run mode', async () => {
    const events: any[] = [];
    bus.on('message', (e) => events.push(e));
    await tickEngine({
      pairId: 'TEST/USDC',
      chain: 'SOL',
      price: 1,
      spreadBps: 10,
      atrPct: 0.01,
      vol24hUsd: 1_000_000,
      depth2pctUsd: 100_000,
      tokenAgeDays: 10,
      projectedNetEdgeBps: 5,
      makerFeeBps: 2,
      takerFeeBps: 5,
      estSlippageBps: 8,
      mode: 'RANGE',
      inventoryUsd: 0,
      inventoryCapUsd: 0,
      status: 'OK',
    });
    expect(events.some(e => e.type === 'ORDER_PLACED')).toBeTruthy();
  });
});


