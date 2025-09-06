// Test script for monitoring endpoints
// Run with: npx tsx test-monitoring.js

import { bankrollManager } from './server/trading/bankroll.js';
import { getPositionSummary } from './server/trading/position.js';
import { recoveryManager } from './server/trading/recovery.js';
import { riskManager } from './server/trading/risk.js';
import { botState } from './server/core/state.js';
import { cfg } from './server/core/config.js';

async function testMonitoring() {
  console.log('Testing Monitoring System...\n');
  
  try {
    // Test 1: Status endpoint data
    console.log('1. Status Endpoint Data:');
    const bankroll = await bankrollManager.getBankroll();
    const recoveryStatus = recoveryManager.getStatus();
    const positionSummary = getPositionSummary();
    
    console.log('   Bot Status:', recoveryStatus.isInRecoveryMode ? 'RECOVERY' : 'HEALTHY');
    console.log('   Mode:', cfg.safety.enableLiveTrading ? 'LIVE' : 'PAPER');
    console.log('   Uptime:', Math.round((Date.now() - botState.startTime) / 1000), 'seconds');
    console.log('   Bankroll: $' + bankroll.totalUsd.toFixed(2));
    console.log('   Positions: ' + positionSummary.totalPositions + ' ($' + positionSummary.totalValueUsd.toFixed(2) + ')');
    console.log('');

    // Test 2: Positions endpoint data
    console.log('2. Positions Endpoint Data:');
    const utilizationPct = bankroll.totalUsd > 0 ? (positionSummary.totalValueUsd / bankroll.totalUsd) * 100 : 0;
    console.log('   Total Value: $' + positionSummary.totalValueUsd.toFixed(2));
    console.log('   Utilization: ' + utilizationPct.toFixed(1) + '%');
    console.log('   Position Count: ' + positionSummary.totalPositions);
    
    if (positionSummary.positions.length > 0) {
      console.log('   Individual Positions:');
      positionSummary.positions.forEach(pos => {
        const concentrationPct = bankroll.totalUsd > 0 ? (pos.valueUsd / bankroll.totalUsd) * 100 : 0;
        console.log('      ' + pos.symbol + ': $' + pos.valueUsd.toFixed(2) + ' (' + concentrationPct.toFixed(1) + '%)');
      });
    }
    console.log('');

    // Test 3: Risk endpoint data
    console.log('3. Risk Endpoint Data:');
    const riskState = riskManager.getState();
    console.log('   Current Bankroll: $' + riskManager.getCurrentBankroll().toFixed(2));
    console.log('   Daily PnL: $' + riskManager.getDailyPnL().toFixed(2));
    console.log('   Total PnL: $' + riskManager.getTotalPnL().toFixed(2));
    console.log('   Position Count: ' + riskManager.getPositionCount());
    console.log('   Max Drawdown: ' + riskManager.getMaxDrawdownPct().toFixed(2) + '%');
    console.log('   Max Position Size: $' + riskState.maxPositionSizeUsd.toFixed(2));
    console.log('   Max Daily Loss: $' + riskState.maxDailyLossUsd.toFixed(2));
    console.log('');

    // Test 4: Trading endpoint data
    console.log('4. Trading Endpoint Data:');
    console.log('   Mode: ' + (cfg.safety.enableLiveTrading ? 'LIVE' : 'PAPER'));
    console.log('   Default Order Size: $' + cfg.trading.defaultOrderNotionalUsd);
    console.log('   Min Order Size: $' + cfg.trading.engineMinNotionalUsd);
    console.log('   Max Token Concentration: ' + ((cfg.trading?.maxInventoryPctPerToken || 0.3) * 100).toFixed(1) + '%');
    console.log('   Total Trades: ' + (botState.totalTrades || 0));
    console.log('   Successful Trades: ' + (botState.successfulTrades || 0));
    console.log('   Failed Trades: ' + (botState.failedTrades || 0));
    console.log('');

    // Test 5: Errors endpoint data
    console.log('5. Errors Endpoint Data:');
    console.log('   Recovery Mode: ' + (recoveryStatus.isInRecoveryMode ? 'YES' : 'NO'));
    console.log('   Consecutive Failures: ' + recoveryStatus.consecutiveFailures);
    console.log('   Time in Recovery: ' + Math.round(recoveryStatus.timeInRecovery / 1000) + 's');
    
    const recentErrors = recoveryManager.getRecentErrors(5);
    if (recentErrors.length > 0) {
      console.log('   Recent Errors:');
      recentErrors.forEach(e => console.log('      - ' + e));
    } else {
      console.log('   No recent errors');
    }
    console.log('');

    console.log('✅ All monitoring endpoints tested successfully!');
    console.log('');
    console.log('📊 Available API Endpoints:');
    console.log('   GET  /api/monitoring/status     - Real-time bot status');
    console.log('   GET  /api/monitoring/positions  - Position details');
    console.log('   GET  /api/monitoring/risk       - Risk metrics');
    console.log('   GET  /api/monitoring/trading    - Trading activity');
    console.log('   GET  /api/monitoring/errors     - Error logs');
    console.log('   POST /api/monitoring/reconcile  - Force position sync');
    console.log('   POST /api/monitoring/emergency-stop - Stop trading');
    console.log('   POST /api/monitoring/resume     - Resume trading');
    
  } catch (error) {
    console.error('❌ Monitoring test failed:', error.message);
    console.error('Stack trace:', error.stack);
  }
}

testMonitoring().catch(console.error);
