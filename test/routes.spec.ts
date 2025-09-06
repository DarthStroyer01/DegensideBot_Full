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
  },
  env: { NODE_ENV: 'test', DATASOURCE: 'MOCK' }
}));
import request from 'supertest';
import express from 'express';
import { registerRoutes } from '../server/routes';
jest.mock('../server/db/drizzle', () => {
  function arrayWithLimit(): any {
    const arr: any = [];
    arr.limit = (_n: number) => arr;
    return arr;
  }
  const fakeSelect = () => ({
    from: () => ({
      orderBy: () => arrayWithLimit(),
      where: () => ({ limit: () => arrayWithLimit() }),
    })
  });
  return {
    db: { select: jest.fn(fakeSelect), insert: { values: jest.fn().mockReturnThis() } },
  };
});

describe('routes', () => {
  const app = express();
  app.use(express.json());
  let server: any;
  beforeAll(async () => {
    server = await registerRoutes(app);
  });

  test('GET /api/pairs', async () => {
    const res = await request(app).get('/api/pairs');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  test('GET /api/risk', async () => {
    const res = await request(app).get('/api/risk');
    expect(res.status).toBe(200);
    expect(typeof res.body).toBe('object');
  });

  test('GET /api/logs', async () => {
    const res = await request(app).get('/api/logs');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('events');
  }, 20000);
});


