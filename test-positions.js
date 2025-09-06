// Comprehensive test script for position reconciliation and bankroll APIs
// Run with: npx tsx test-positions.js

import { bankrollManager } from './server/trading/bankroll.js';
import { reconcilePositions, getPositionSummary } from './server/trading/position.js';
import { recoveryManager } from './server/trading/recovery.js';

async function testAPIs() {
  console.log('Starting comprehensive API tests...\n');
  
  try {
    // Test 1: Bankroll Manager
    console.log('1. Testing Bankroll Manager...');
    const bankroll = await bankrollManager.getBankroll();
    console.log('   SUCCESS: Bankroll fetched successfully');
    console.log('   Total: $' + bankroll.totalUsd.toFixed(2));
    console.log('   Source: ' + bankroll.source);
    console.log('   Last Updated: ' + new Date(bankroll.lastUpdated).toLocaleString());
    
    const summary = await bankrollManager.getSummary();
    console.log('   Utilization: ' + summary.utilizationPct.toFixed(1) + '%');
    console.log('');
    
    // Test 2: Position Reconciliation
    console.log('2. Testing Position Reconciliation...');
    const reconciliation = await reconcilePositions();
    console.log('   SUCCESS: Reconciliation completed');
    console.log('   Positions synced: ' + reconciliation.synced);
    console.log('   Discrepancies: ' + reconciliation.discrepancies.length);
    console.log('   Errors: ' + reconciliation.errors.length);
    
    if (reconciliation.discrepancies.length > 0) {
      console.log('   Discrepancies:');
      reconciliation.discrepancies.forEach(d => console.log('      - ' + d));
    }
    
    if (reconciliation.errors.length > 0) {
      console.log('   Errors:');
      reconciliation.errors.forEach(e => console.log('      - ' + e));
    }
    console.log('');
    
    // Test 3: Position Summary
    console.log('3. Testing Position Summary...');
    const positionSummary = getPositionSummary();
    console.log('   Total Positions: ' + positionSummary.totalPositions);
    console.log('   Total Value: $' + positionSummary.totalValueUsd.toFixed(2));
    
    if (positionSummary.positions.length > 0) {
      console.log('   Individual Positions:');
      positionSummary.positions.forEach(pos => {
        const pnlColor = pos.pnlPct >= 0 ? 'GREEN' : 'RED';
        console.log('      ' + pnlColor + ' ' + pos.symbol + ': ' + pos.qty.toFixed(6) + ' @ $' + pos.avgCost.toFixed(6) + ' (PnL: ' + pos.pnlPct.toFixed(2) + '%)');
      });
    } else {
      console.log('   No positions found');
    }
    console.log('');
    
    // Test 4: Recovery Manager Status
    console.log('4. Testing Recovery Manager...');
    const recoveryStatus = recoveryManager.getStatus();
    console.log('   Recovery Mode: ' + (recoveryStatus.isInRecoveryMode ? 'YES' : 'NO'));
    console.log('   Consecutive Failures: ' + recoveryStatus.consecutiveFailures);
    console.log('   Time in Recovery: ' + Math.round(recoveryStatus.timeInRecovery / 1000) + 's');
    
    const recentErrors = recoveryManager.getRecentErrors(5);
    if (recentErrors.length > 0) {
      console.log('   Recent Errors:');
      recentErrors.forEach(e => console.log('      - ' + e));
    }
    console.log('');
    
    console.log('All tests completed successfully!');
    
  } catch (error) {
    console.error('Test failed:', error.message);
    console.error('Stack trace:', error.stack);
  }
}

testAPIs().catch(console.error);
