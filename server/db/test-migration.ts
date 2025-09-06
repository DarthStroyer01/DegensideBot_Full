import { db } from "./drizzle";
import { sql } from "drizzle-orm";

console.log('[test] Starting migration test...');

async function testMigration() {
  try {
    console.log('[test] Testing database connection...');
    
    // Test basic connection
    const result = await db.execute(sql`SELECT 1 as test`);
    console.log('[test] Database connection successful:', result);
    
    // Test if trading_pairs table exists
    const tableCheck = await db.execute(sql`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_name = 'trading_pairs'
    `);
    console.log('[test] Current trading_pairs columns:', tableCheck);
    
    // Try to add the column
    console.log('[test] Attempting to add symbol_base column...');
    await db.execute(sql`
      ALTER TABLE trading_pairs 
      ADD COLUMN IF NOT EXISTS symbol_base TEXT
    `);
    console.log('[test] ✅ symbol_base column added successfully!');
    
    // Check again
    const updatedCheck = await db.execute(sql`
      SELECT column_name, data_type 
      FROM information_schema.columns 
      WHERE table_name = 'trading_pairs' AND column_name = 'symbol_base'
    `);
    console.log('[test] Updated columns check:', updatedCheck);
    
  } catch (error) {
    console.error('[test] ❌ Error:', error);
  }
}

testMigration()
  .then(() => {
    console.log('[test] Test completed');
    process.exit(0);
  })
  .catch((error) => {
    console.error('[test] Test failed:', error);
    process.exit(1);
  });
