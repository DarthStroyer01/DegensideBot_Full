# Test script for position reconciliation and bankroll APIs
# Run this to check your current positions without starting the full bot

Write-Host "🔍 Testing Position Reconciliation and Bankroll APIs..." -ForegroundColor Cyan
Write-Host ""

# Load environment variables from .env file
if (Test-Path ".env") {
    Get-Content ".env" | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
            $parts = $line.Split("=", 2)
            if ($parts.Length -eq 2) {
                $name = $parts[0].Trim()
                $value = $parts[1].Trim()
                Set-Item -Path "env:$name" -Value $value
            }
        }
    }
    Write-Host "✅ Loaded environment variables from .env file" -ForegroundColor Green
} else {
    Write-Host "⚠️  No .env file found - make sure your API credentials are set" -ForegroundColor Yellow
}

# Set some defaults for testing
$env:NODE_ENV = "development"
$env:ENABLE_LIVE_TRADING = "false"  # Safety: keep this false for testing

Write-Host "📋 Environment Variables:" -ForegroundColor Yellow
Write-Host "  NODE_ENV: $env:NODE_ENV"
Write-Host "  DATABASE_URL: $env:DATABASE_URL"
Write-Host "  ENABLE_LIVE_TRADING: $env:ENABLE_LIVE_TRADING"
Write-Host "  DEFINITIVE_API_KEY: $env:DEFINITIVE_API_KEY"
Write-Host ""

# Create a simple test script
$testScript = @"
const { bankrollManager } = require('./server/trading/bankroll');
const { reconcilePositions, getPositionSummary } = require('./server/trading/position');
const { recoveryManager } = require('./server/trading/recovery');

async function testAPIs() {
  console.log('🚀 Starting API tests...\n');
  
  try {
    // Test 1: Bankroll Manager
    console.log('1️⃣ Testing Bankroll Manager...');
    const bankroll = await bankrollManager.getBankroll();
    console.log('   ✅ Bankroll fetched successfully');
    console.log(\`   💰 Total: $\${bankroll.totalUsd.toFixed(2)}\`);
    console.log(\`   📊 Source: \${bankroll.source}\`);
    console.log(\`   ⏰ Last Updated: \${new Date(bankroll.lastUpdated).toLocaleString()}\`);
    
    const summary = await bankrollManager.getSummary();
    console.log(\`   📈 Utilization: \${summary.utilizationPct.toFixed(1)}%\`);
    console.log('');
    
    // Test 2: Position Reconciliation
    console.log('2️⃣ Testing Position Reconciliation...');
    const reconciliation = await reconcilePositions();
    console.log(\`   ✅ Reconciliation completed\`);
    console.log(\`   📦 Positions synced: \${reconciliation.synced}\`);
    console.log(\`   ⚠️  Discrepancies: \${reconciliation.discrepancies.length}\`);
    console.log(\`   ❌ Errors: \${reconciliation.errors.length}\`);
    
    if (reconciliation.discrepancies.length > 0) {
      console.log('   📝 Discrepancies:');
      reconciliation.discrepancies.forEach(d => console.log(\`      - \${d}\`));
    }
    
    if (reconciliation.errors.length > 0) {
      console.log('   🚨 Errors:');
      reconciliation.errors.forEach(e => console.log(\`      - \${e}\`));
    }
    console.log('');
    
    // Test 3: Position Summary
    console.log('3️⃣ Testing Position Summary...');
    const positionSummary = getPositionSummary();
    console.log(\`   📊 Total Positions: \${positionSummary.totalPositions}\`);
    console.log(\`   💰 Total Value: $\${positionSummary.totalValueUsd.toFixed(2)}\`);
    
    if (positionSummary.positions.length > 0) {
      console.log('   📋 Individual Positions:');
      positionSummary.positions.forEach(pos => {
        const pnlColor = pos.pnlPct >= 0 ? '🟢' : '🔴';
        console.log(\`      \${pnlColor} \${pos.symbol}: \${pos.qty.toFixed(6)} @ $\${pos.avgCost.toFixed(6)} (PnL: \${pos.pnlPct.toFixed(2)}%)\`);
      });
    } else {
      console.log('   📭 No positions found');
    }
    console.log('');
    
    // Test 4: Recovery Manager Status
    console.log('4️⃣ Testing Recovery Manager...');
    const recoveryStatus = recoveryManager.getStatus();
    console.log(\`   🔄 Recovery Mode: \${recoveryStatus.isInRecoveryMode ? 'YES' : 'NO'}\`);
    console.log(\`   📊 Consecutive Failures: \${recoveryStatus.consecutiveFailures}\`);
    console.log(\`   ⏰ Time in Recovery: \${Math.round(recoveryStatus.timeInRecovery / 1000)}s\`);
    
    const recentErrors = recoveryManager.getRecentErrors(5);
    if (recentErrors.length > 0) {
      console.log('   🚨 Recent Errors:');
      recentErrors.forEach(e => console.log(\`      - \${e}\`));
    }
    console.log('');
    
    console.log('✅ All tests completed successfully!');
    
  } catch (error) {
    console.error('❌ Test failed:', error.message);
    console.error('Stack trace:', error.stack);
  }
}

testAPIs().catch(console.error);
"@

# Write the test script to a temporary file
$testScript | Out-File -FilePath "temp-test.js" -Encoding UTF8

Write-Host "🧪 Running API Tests..." -ForegroundColor Green
Write-Host ""

# Run the test
node temp-test.js

# Clean up
Remove-Item "temp-test.js" -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "🏁 Test completed!" -ForegroundColor Cyan
Write-Host ""
Write-Host "💡 Next steps:" -ForegroundColor Yellow
Write-Host "  1. Check the output above for any errors"
Write-Host "  2. Verify your positions match what you see in Definitive"
Write-Host "  3. If everything looks good, you can start the full bot"
Write-Host ""
