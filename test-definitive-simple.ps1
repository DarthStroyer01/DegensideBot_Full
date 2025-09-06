# Simple test script for Definitive API
# This tests just the basic API connectivity without the full bot infrastructure

Write-Host "🔍 Testing Definitive API Directly..." -ForegroundColor Cyan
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

Write-Host "📋 Environment Variables:" -ForegroundColor Yellow
Write-Host "  DEFINITIVE_API_KEY: $env:DEFINITIVE_API_KEY"
Write-Host "  DEFINITIVE_API_SECRET: $env:DEFINITIVE_API_SECRET"
Write-Host ""

# Create a simple test script
$testScript = @"
const { getPortfolioBalances } = require('./server/trading/adapters/definitive/trading');

async function testDefinitiveAPI() {
  console.log('🚀 Testing Definitive API...\n');
  
  try {
    // Test portfolio balances
    console.log('1️⃣ Fetching portfolio balances...');
    const portfolio = await getPortfolioBalances();
    
    if (portfolio) {
      console.log('   ✅ Portfolio data received');
      console.log(\`   💰 Total USD: $\${portfolio.totalUsd?.toFixed(2) || 'N/A'}\`);
      console.log(\`   📦 Total Items: \${portfolio.items?.length || 0}\`);
      
      if (portfolio.items && portfolio.items.length > 0) {
        console.log('   📋 Individual Positions:');
        portfolio.items.forEach((item, index) => {
          if (item.amount > 0) {
            const value = item.usdValue || 0;
            const price = item.amount > 0 ? value / item.amount : 0;
            console.log(\`      \${index + 1}. \${item.symbol}: \${item.amount.toFixed(6)} @ $\${price.toFixed(6)} = $\${value.toFixed(2)}\`);
          }
        });
      } else {
        console.log('   📭 No positions found');
      }
    } else {
      console.log('   ❌ No portfolio data received');
    }
    
    console.log('');
    console.log('✅ Definitive API test completed!');
    
  } catch (error) {
    console.error('❌ API test failed:', error.message);
    console.error('Stack trace:', error.stack);
  }
}

testDefinitiveAPI().catch(console.error);
"@

# Write the test script to a temporary file
$testScript | Out-File -FilePath "temp-definitive-test.js" -Encoding UTF8

Write-Host "🧪 Running Definitive API Test..." -ForegroundColor Green
Write-Host ""

# Run the test
node temp-definitive-test.js

# Clean up
Remove-Item "temp-definitive-test.js" -ErrorAction SilentlyContinue

Write-Host ""
Write-Host "🏁 Test completed!" -ForegroundColor Cyan
Write-Host ""
Write-Host "💡 If this works, you can run the full position test with:" -ForegroundColor Yellow
Write-Host "  .\test-positions.ps1"
Write-Host ""
