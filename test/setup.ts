process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://user:pass@localhost:5432/db';
process.env.NODE_ENV = 'test';
process.env.DEF_API_BASE = process.env.DEF_API_BASE || 'https://ddp.definitive.fi';
process.env.DEF_API_KEY = process.env.DEF_API_KEY || 'test_key';
process.env.DEF_API_SECRET = process.env.DEF_API_SECRET || 'dpks_test_secret';
process.env.DATASOURCE = process.env.DATASOURCE || 'MOCK';


