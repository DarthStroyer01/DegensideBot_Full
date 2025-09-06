import request from 'supertest';
import express from 'express';
import { registerRoutes } from '../server/routes';
jest.mock('../server/db/drizzle', () => ({
  db: {
    select: jest.fn(() => ({
      from: () => ({ orderBy: () => ([]), limit: () => ([]), where: () => ({ limit: () => ([]) }) })
    })),
  },
}));

describe('health', () => {
  const app = express();
  app.use(express.json());
  let server: any;
  beforeAll(async () => {
    server = await registerRoutes(app);
  });

  test('GET /api/health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('adapter');
  });
});


