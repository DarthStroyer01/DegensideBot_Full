import { db } from "./drizzle";
import { sql } from "drizzle-orm";

console.log('[tables] Creating missing tables...');

async function createTables() {
  try {
    // Create positions table
    console.log('[tables] Creating positions table...');
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS positions (
        id SERIAL PRIMARY KEY,
        pair_id INTEGER NOT NULL REFERENCES trading_pairs(id),
        symbol TEXT NOT NULL,
        base_mint TEXT NOT NULL,
        quote_mint TEXT NOT NULL,
        qty NUMERIC(30, 12) DEFAULT '0',
        avg_cost_usd NUMERIC(30, 12) DEFAULT '0',
        entry_price NUMERIC(30, 12),
        opened_at TIMESTAMPTZ,
        last_fill_at TIMESTAMPTZ DEFAULT NOW(),
        last_update_at TIMESTAMPTZ DEFAULT NOW(),
        status VARCHAR(16) DEFAULT 'ACTIVE',
        UNIQUE(pair_id, base_mint)
      )
    `);
    console.log('[tables] ✅ positions table created');
    
    // Create position_snapshots table
    console.log('[tables] Creating position_snapshots table...');
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS position_snapshots (
        id SERIAL PRIMARY KEY,
        position_id INTEGER NOT NULL REFERENCES positions(id),
        ts TIMESTAMPTZ DEFAULT NOW(),
        qty NUMERIC(30, 12) NOT NULL,
        price_usd NUMERIC(30, 12) NOT NULL,
        value_usd NUMERIC(30, 12) NOT NULL,
        pnl_usd NUMERIC(30, 12) DEFAULT '0',
        pnl_pct NUMERIC(10, 4) DEFAULT '0'
      )
    `);
    console.log('[tables] ✅ position_snapshots table created');
    
    // Verify tables exist
    const tablesCheck = await db.execute(sql`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_name IN ('positions', 'position_snapshots')
      ORDER BY table_name
    `);
    console.log('[tables] Created tables:', tablesCheck);
    
    console.log('[tables] ✅ All tables created successfully!');
    
  } catch (error) {
    console.error('[tables] ❌ Table creation failed:', error);
    throw error;
  }
}

// Run the table creation
createTables()
  .then(() => {
    console.log('[tables] Table creation completed successfully');
    process.exit(0);
  })
  .catch((error) => {
    console.error('[tables] Table creation failed:', error);
    process.exit(1);
  });
