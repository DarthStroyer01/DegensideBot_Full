import { db } from "./drizzle";
import { sql } from "drizzle-orm";

console.log('[fix] Starting manual database fix...');

async function fixDatabase() {
  try {
    console.log('[fix] Testing database connection...');
    
    // Test basic connection
    const result = await db.execute(sql`SELECT 1 as test`);
    console.log('[fix] Database connection successful:', result);
    
    // Check current columns
    const tableCheck = await db.execute(sql`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_name = 'trading_pairs'
      ORDER BY column_name
    `);
    console.log('[fix] Current trading_pairs columns:', tableCheck);
    
    // Add missing symbol_quote column
    console.log('[fix] Adding symbol_quote column...');
    await db.execute(sql`
      ALTER TABLE trading_pairs 
      ADD COLUMN IF NOT EXISTS symbol_quote TEXT
    `);
    console.log('[fix] ✅ symbol_quote column added');
    
    // Check if positions table exists
    const positionsCheck = await db.execute(sql`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_name = 'positions'
    `);
    console.log('[fix] Positions table check:', positionsCheck);
    
    // Create positions table if it doesn't exist
    if (positionsCheck.length === 0) {
      console.log('[fix] Creating positions table...');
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
      console.log('[fix] ✅ positions table created');
    }
    
    // Create position_snapshots table if it doesn't exist
    const snapshotsCheck = await db.execute(sql`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_name = 'position_snapshots'
    `);
    console.log('[fix] Position_snapshots table check:', snapshotsCheck);
    
    if (snapshotsCheck.length === 0) {
      console.log('[fix] Creating position_snapshots table...');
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
      console.log('[fix] ✅ position_snapshots table created');
    }
    
    // Final check
    const finalCheck = await db.execute(sql`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_name = 'trading_pairs'
      ORDER BY column_name
    `);
    console.log('[fix] Final trading_pairs columns:', finalCheck);
    
    console.log('[fix] ✅ Database fix completed successfully!');
    
  } catch (error) {
    console.error('[fix] ❌ Database fix failed:', error);
    throw error;
  }
}

// Run the fix
fixDatabase()
  .then(() => {
    console.log('[fix] Fix completed successfully');
    process.exit(0);
  })
  .catch((error) => {
    console.error('[fix] Fix failed:', error);
    process.exit(1);
  });
