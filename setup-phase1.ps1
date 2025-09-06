# Setup Phase 1 Environment Variables
# This script sets up the environment for testing the bot

Write-Host "Setting up Phase 1 environment variables..." -ForegroundColor Green
Write-Host ""

# Load environment variables from .env file if it exists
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

# Set Phase 1 specific variables
$env:NODE_ENV = "development"
$env:DATABASE_URL = "postgresql://localhost:5432/degensidebot"

# Bot configuration
$env:ENABLE_LIVE_TRADING = "false"  # PAPER TRADING MODE - SAFETY FIRST
$env:ENABLE_TRADING = "true"        # Legacy support
$env:ENABLE_EXITS = "true"
$env:BOT_MODE = "DEGEN"

# Trading parameters
$env:DEFAULT_ORDER_NOTIONAL_USD = "1.10"
$env:ENGINE_MIN_NOTIONAL_USD = "1.0"

# Definitive API fallback settings
$env:DEF_FALLBACK_ENABLED = "true"
$env:DEF_FALLBACK_MAX_RETRIES = "3"
$env:DEF_FALLBACK_RETRY_DELAY_MS = "1000"
$env:DEF_FALLBACK_CIRCUIT_BREAKER_THRESHOLD = "5"
$env:DEF_FALLBACK_CIRCUIT_BREAKER_TIMEOUT_MS = "30000"

Write-Host ""
Write-Host "Phase 1 Environment Variables Set:" -ForegroundColor Yellow
Write-Host "  NODE_ENV: $env:NODE_ENV"
Write-Host "  DATABASE_URL: $env:DATABASE_URL"
Write-Host "  ENABLE_LIVE_TRADING: $env:ENABLE_LIVE_TRADING (PAPER MODE)"
Write-Host "  ENABLE_TRADING: $env:ENABLE_TRADING"
Write-Host "  ENABLE_EXITS: $env:ENABLE_EXITS"
Write-Host "  BOT_MODE: $env:BOT_MODE"
Write-Host "  DEFAULT_ORDER_NOTIONAL_USD: $env:DEFAULT_ORDER_NOTIONAL_USD"
Write-Host "  ENGINE_MIN_NOTIONAL_USD: $env:ENGINE_MIN_NOTIONAL_USD"
Write-Host "  DEFINITIVE_API_KEY: $env:DEFINITIVE_API_KEY"
Write-Host "  DEFINITIVE_API_SECRET: $env:DEFINITIVE_API_SECRET"
Write-Host ""

# Check for required API credentials
if (-not $env:DEFINITIVE_API_KEY -or -not $env:DEFINITIVE_API_SECRET) {
    Write-Host "❌ CRITICAL: Missing Definitive API credentials!" -ForegroundColor Red
    Write-Host "   Please set DEFINITIVE_API_KEY and DEFINITIVE_API_SECRET in your .env file" -ForegroundColor Red
    Write-Host "   The bot cannot run without these credentials." -ForegroundColor Red
    Write-Host ""
    exit 1
}

Write-Host "✅ Phase 1 environment setup complete!" -ForegroundColor Green
Write-Host "You can now start the bot with: npm run dev" -ForegroundColor Cyan
Write-Host ""
Write-Host "📋 Next steps:" -ForegroundColor Yellow
Write-Host "   1. Make sure PostgreSQL is running on localhost:5432" -ForegroundColor White
Write-Host "   2. Ensure database 'degensidebot' exists" -ForegroundColor White
Write-Host "   3. Run: npm run dev" -ForegroundColor White
Write-Host ""
