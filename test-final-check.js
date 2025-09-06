// Final verification script before running the bot
// Run with: npx tsx test-final-check.js

import { cfg } from './server/core/config.js';
import { bankrollManager } from './server/trading/bankroll.js';
import { getPositionSummary } from './server/trading/position.js';
import { recoveryManager } from './server/trading/recovery.js';

async function finalCheck() {
  console.log('🔍 FINAL BOT READINESS CHECK\n');
  
  try {
    // 1. Environment Configuration Check
    console.log('1. Environment Configuration:');
    console.log('   ✅ NODE_ENV:', process.env.NODE_ENV);
    console.log('   ✅ DATABASE_URL:', process.env.DATABASE_URL ? 'SET' : '❌ MISSING');
    console.log('   ✅ DEF_API_KEY:', process.env.DEF_API_KEY ? 'SET' : '❌ MISSING');
    console.log('   ✅ DEF_API_SECRET:', process.env.DEF_API_SECRET ? 'SET' : '❌ MISSING');
    console.log('   ✅ BIRDEYE_API_KEY:', process.env.BIRDEYE_API_KEY ? 'SET' : '❌ MISSING');
    console.log('');

    // 2. Safety Configuration Check
    console.log('2. Safety Configuration:');
    console.log('   ✅ ENABLE_LIVE_TRADING:', cfg.safety.enableLiveTrading ? 'LIVE' : 'PAPER');
    console.log('   ✅ ENABLE_TRADING:', process.env.ENABLE_TRADING);
    console.log('   ✅ ENABLE_EXITS:', cfg.exits.enabled ? 'ENABLED' : 'DISABLED');
    console.log('   ✅ BOT_PAUSED:', process.env.BOT_PAUSED === 'true' ? 'PAUSED' : 'RUNNING');
    console.log('   ✅ BOT_MODE:', process.env.BOT_MODE || 'PRUDENT');
    console.log('');

    // 3. Trading Configuration Check
    console.log('3. Trading Configuration:');
    console.log('   ✅ DEFAULT_ORDER_NOTIONAL_USD:', cfg.trading.defaultOrderNotionalUsd);
    console.log('   ✅ ENGINE_MIN_NOTIONAL_USD:', cfg.trading.engineMinNotionalUsd);
    console.log('   ✅ DEF_VAULT_ID:', process.env.DEF_VAULT_ID ? 'SET' : '❌ MISSING');
    console.log('');

    // 4. API Connectivity Test
    console.log('4. API Connectivity Test:');
    try {
      const bankroll = await bankrollManager.getBankroll();
      console.log('   ✅ Definitive API: CONNECTED');
      console.log('   ✅ Bankroll: $' + bankroll.totalUsd.toFixed(2));
      console.log('   ✅ Source:', bankroll.source);
    } catch (error) {
      console.log('   ❌ Definitive API: FAILED -', error.message);
    }
    console.log('');

    // 5. System Health Check
    console.log('5. System Health:');
    const recoveryStatus = recoveryManager.getStatus();
    const positionSummary = getPositionSummary();
    
    console.log('   ✅ Recovery Mode:', recoveryStatus.isInRecoveryMode ? 'YES' : 'NO');
    console.log('   ✅ Consecutive Failures:', recoveryStatus.consecutiveFailures);
    console.log('   ✅ Position Count:', positionSummary.totalPositions);
    console.log('   ✅ Total Position Value: $' + positionSummary.totalValueUsd.toFixed(2));
    console.log('');

    // 6. Safety Assessment
    console.log('6. Safety Assessment:');
    const isPaperTrading = !cfg.safety.enableLiveTrading;
    const isPaused = process.env.BOT_PAUSED === 'true';
    const hasApiKeys = process.env.DEF_API_KEY && process.env.DEF_API_SECRET;
    const hasDatabase = process.env.DATABASE_URL;
    
    if (isPaperTrading) {
      console.log('   ✅ PAPER TRADING MODE - No real money will be traded');
    } else {
      console.log('   ⚠️  LIVE TRADING MODE - Real money will be traded!');
    }
    
    if (isPaused) {
      console.log('   ✅ BOT IS PAUSED - Safe to start');
    } else {
      console.log('   ⚠️  BOT IS NOT PAUSED - Will start trading immediately');
    }
    
    if (hasApiKeys) {
      console.log('   ✅ API credentials configured');
    } else {
      console.log('   ❌ API credentials missing');
    }
    
    if (hasDatabase) {
      console.log('   ✅ Database configured');
    } else {
      console.log('   ❌ Database missing');
    }
    console.log('');

    // 7. Final Recommendation
    console.log('7. Final Recommendation:');
    
    if (!hasApiKeys) {
      console.log('   ❌ DO NOT START - Missing API credentials');
      return;
    }
    
    if (!hasDatabase) {
      console.log('   ❌ DO NOT START - Missing database configuration');
      return;
    }
    
    if (isPaperTrading && !isPaused) {
      console.log('   ✅ SAFE TO START - Paper trading mode, bot not paused');
      console.log('   📋 Next: Run "npm run dev" to start the bot');
    } else if (isPaperTrading && isPaused) {
      console.log('   ✅ SAFE TO START - Paper trading mode, bot is paused');
      console.log('   📋 Next: Run "npm run dev", then unpause via API');
    } else if (!isPaperTrading) {
      console.log('   ⚠️  CAUTION - Live trading mode enabled');
      console.log('   📋 Next: Double-check settings before running "npm run dev"');
    }
    
    console.log('');
    console.log('🎯 Bot is ready for testing!');
    
  } catch (error) {
    console.error('❌ Final check failed:', error.message);
    console.error('Stack trace:', error.stack);
  }
}

finalCheck().catch(console.error);
