import { db } from "./drizzle";
import { sql } from "drizzle-orm";

/**
 * Migration script to add positions and position_snapshots tables
 * Run this before starting the server with the new schema
 */
export async function migratePositionsTables(): Promise<void> {
  console.log('[migration] Starting positions tables migration...');
  
  try {
    // Create positions table
    console.log('[migration] Creating positions table...');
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
    
    // Create position_snapshots table
    console.log('[migration] Creating position_snapshots table...');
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
    
    // Create indexes for better performance
    console.log('[migration] Creating indexes...');
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS idx_positions_symbol ON positions(symbol)
    `);
    
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS idx_positions_base_mint ON positions(base_mint)
    `);
    
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS idx_position_snapshots_position_id ON position_snapshots(position_id)
    `);
    
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS idx_position_snapshots_ts ON position_snapshots(ts)
    `);
    
    console.log('[migration] ✅ Positions tables migration completed successfully');
    
  } catch (error) {
    console.error('[migration] ❌ Error during positions tables migration:', error);
    throw error;
  }
}

// Run migration if called directly
if (import.meta.url === `file://${process.argv[1]}`) {
  migratePositionsTables()
    .then(() => {
      console.log('[migration] Migration completed successfully');
      process.exit(0);
    })
    .catch((error) => {
      console.error('[migration] Migration failed:', error);
      process.exit(1);
    });
}
