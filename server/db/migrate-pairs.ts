import { db } from "./drizzle";
import { sql } from "drizzle-orm";

/**
 * Migration script to update trading_pairs table for mint-based resolution
 * Run this before starting the server with the new schema
 */
export async function migratePairsTable(): Promise<void> {
  console.log('[migration] Starting trading_pairs table migration...');
  
  try {
    // Add new columns for display-only symbols
    console.log('[migration] Adding symbol_base and symbol_quote columns...');
    await db.execute(sql`
      ALTER TABLE trading_pairs 
      ADD COLUMN IF NOT EXISTS symbol_base TEXT,
      ADD COLUMN IF NOT EXISTS symbol_quote TEXT
    `);
    
    // Update existing rows to populate symbol_base and symbol_quote
    console.log('[migration] Populating symbol columns from existing data...');
    await db.execute(sql`
      UPDATE trading_pairs 
      SET 
        symbol_base = SPLIT_PART(symbol, '/', 1),
        symbol_quote = SPLIT_PART(symbol, '/', 2)
      WHERE symbol_base IS NULL OR symbol_quote IS NULL
    `);
    
    // Create new unique index for mint-based resolution
    console.log('[migration] Creating mint-based unique index...');
    await db.execute(sql`
      CREATE UNIQUE INDEX IF NOT EXISTS trading_pairs_mint_unique 
      ON trading_pairs (chain, base_address, quote_address)
    `);
    
    // Drop the old chain+base+quote index if it exists (replaced by mint-based one)
    console.log('[migration] Dropping old chain+base+quote index...');
    await db.execute(sql`
      DROP INDEX IF EXISTS trading_pairs_chain_base_quote_uq
    `);
    
    console.log('[migration] ✅ Trading pairs migration complete!');
    
  } catch (error) {
    console.error('[migration] ❌ Migration failed:', error);
    throw error;
  }
}

// Run migration if this file is executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  migratePairsTable()
    .then(() => {
      console.log('[migration] Migration completed successfully');
      process.exit(0);
    })
    .catch((error) => {
      console.error('[migration] Migration failed:', error);
      process.exit(1);
    });
}
