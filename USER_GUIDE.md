# DegenSideBot - Complete User Guide

## Table of Contents
1. [Production User Manual](#production-user-manual)
2. [Developer Guide](#developer-guide)
3. [Configuration Reference](#configuration-reference)
4. [Troubleshooting](#troubleshooting)

---

# Production User Manual

## Overview
DegenSideBot is a professional-grade cryptocurrency trading bot designed for automated market making and arbitrage opportunities. It features comprehensive risk management, real-time monitoring, and a modern web dashboard.

## Key Features
- **Real-time Trading Dashboard** - Live KPI monitoring and trading controls
- **Automated Risk Management** - Circuit breakers, position limits, and drawdown protection
- **Multi-chain Support** - Solana, Ethereum, Base, and more
- **Professional UI** - Robinhood-inspired interface with dark theme
- **Live Trading & Paper Mode** - Switch between real and simulated trading

## Getting Started

### 1. Environment Setup
Create a `.env` file in the root directory:

```bash
# Core Configuration
NODE_ENV=production
PORT=8080
DATASOURCE=REAL  # or MOCK for testing

# Database
DATABASE_URL=your_database_connection_string

# Trading Safety (CRITICAL)
ENABLE_LIVE_TRADING=false  # Set to true ONLY when ready
ENABLE_EXITS=false         # Set to true for automatic position management

# Definitive API (for live trading)
DEF_API_KEY=your_api_key
DEF_API_SECRET=your_api_secret
DEF_VAULT_ID=your_vault_id

# Discovery APIs
BIRDEYE_API_KEY=your_birdeye_key
GECKO_TERMINAL_BASE=https://api.geckoterminal.com/api/v2

# RPC Endpoints
SOLANA_RPC=your_solana_rpc_url
ETH_RPC=your_ethereum_rpc_url
```

### 2. Installation & Startup
```bash
# Install dependencies
npm install

# Run database migrations
npm run db:push

# Start the server
npm run dev      # Development
npm run start    # Production
```

### 3. Access the Dashboard
Open your browser to `http://localhost:8080` (or your configured port)

## Dashboard Navigation

### Main Dashboard
- **KPI Cards**: Real-time bankroll, PnL, and position metrics
- **Trading Panel**: Active positions and recent trades
- **Activity Stream**: Live event feed with filtering

### Trading Pairs
- **Pair Explorer**: Browse available trading opportunities
- **Filters**: Sort by volume, liquidity, price change, etc.
- **Trading Controls**: Manual buy/sell buttons (when enabled)

### Bot Controls
- **Risk Management**: Configure position limits and circuit breakers
- **Trading Parameters**: Set order sizes, slippage, and timing
- **Safety Rails**: Enable/disable live trading and exits

### Analytics
- **Performance Metrics**: Win rate, Sharpe ratio, drawdown analysis
- **Heatmaps**: Visual representation of trading performance
- **Auto-suggestions**: AI-powered trading recommendations

### Settings
- **API Configuration**: Manage external service connections
- **UI Preferences**: Customize dashboard appearance
- **Risk Parameters**: Fine-tune safety thresholds

## Trading Modes

### Paper Trading (Default)
- Simulated trades with no real money
- Perfect for testing strategies
- Set `DATASOURCE=MOCK` in environment

### Live Trading
- **WARNING**: Real money at risk
- Requires valid API keys and vault setup
- Set `ENABLE_LIVE_TRADING=true` only when ready

## Risk Management

### Automatic Protections
- **Circuit Breaker**: Stops trading after consecutive losses
- **Position Limits**: Maximum 5% per token, 50% total exposure
- **Drawdown Caps**: Daily (5%) and total (15%) loss limits
- **Cooldown Periods**: Minimum time between trades

### Manual Controls
- **Emergency Stop**: Immediate halt to all trading
- **Position Flattening**: Force exit all positions
- **Risk Level Adjustment**: Modify safety thresholds

## Safety Checklist

Before enabling live trading:
- [ ] Test thoroughly in paper mode
- [ ] Verify API keys and vault access
- [ ] Set appropriate position limits
- [ ] Configure emergency stop levels
- [ ] Test risk management triggers
- [ ] Have recovery procedures ready

---

# Developer Guide

## Architecture Overview

### Tech Stack
- **Backend**: Node.js + TypeScript + Express
- **Frontend**: React 18 + TypeScript + Vite
- **Database**: PostgreSQL + Drizzle ORM
- **Real-time**: WebSocket + Server-Sent Events
- **Styling**: TailwindCSS + Radix UI components

### Project Structure
```
DegensideBot/
├── client/                 # React frontend
│   ├── src/
│   │   ├── components/    # Reusable UI components
│   │   ├── pages/        # Route components
│   │   ├── store/        # Zustand state management
│   │   └── lib/          # Utilities and API clients
├── server/                # Node.js backend
│   ├── core/             # Core services (config, events, state)
│   ├── trading/          # Trading logic and adapters
│   ├── db/               # Database schema and connections
│   └── routes/           # API endpoints
└── shared/                # Shared types and utilities
```

## Development Setup

### Prerequisites
- Node.js 18+
- PostgreSQL database
- API keys for external services

### Local Development
```bash
# Install dependencies
npm install

# Set up environment
cp .env.example .env
# Edit .env with your configuration

# Start development servers
npm run dev              # Backend + frontend
npm run dev:frontend     # Frontend only
npm run dev:backend      # Backend only
```

### Database Management
```bash
# Generate migrations
npm run db:generate

# Apply migrations
npm run db:push

# Reset database (development only)
npm run db:reset
```

## Core Components

### 1. Trading Engine (`server/trading/engine.ts`)
The main trading logic that processes market opportunities:

```typescript
export async function tickEngine(pair: PairMetrics): Promise<void> {
  // Pre-filtering for quality opportunities
  const shouldQuote = shouldQuote(token, notionalUsd);
  
  // Risk management checks
  const riskCheck = riskManager.checkTradeAllowed(/* params */);
  
  // Execute trades (live or paper)
  if (liveTradingEnabled) {
    // Real trading logic
  } else {
    // Paper trading simulation
  }
}
```

### 2. Risk Manager (`server/trading/risk.ts`)
Comprehensive risk management with multiple protection layers:

```typescript
export class RiskManager {
  // Circuit breaker for consecutive losses
  // Position size limits
  // Drawdown protection
  // Trading frequency limits
  
  checkTradeAllowed(): RiskCheckResult {
    // Multiple safety checks
    // Returns allowed/denied with reason
  }
}
```

### 3. Trading Adapters (`server/trading/adapters/`)
Interface with external trading platforms:

- **Definitive**: Main trading platform
- **Jupiter**: Solana DEX aggregator
- **EVM Aggregator**: Ethereum/BSC support

### 4. Frontend State Management
Zustand stores for different domains:

```typescript
// client/src/store/risk.ts
export const useRiskStore = create<RiskState>((set) => ({
  // Risk configuration state
  // Position tracking
  // PnL calculations
}));
```

## Adding New Features

### 1. New Trading Strategy
1. Create strategy file in `server/trading/strategies/`
2. Implement strategy interface
3. Add to engine's strategy selection
4. Update risk manager if needed

### 2. New Data Source
1. Create adapter in `server/trading/adapters/`
2. Implement standard interface
3. Add to discovery service
4. Update configuration schema

### 3. New UI Component
1. Create component in `client/src/components/`
2. Add to appropriate page
3. Update routing if needed
4. Add to component library

### 4. New API Endpoint
1. Create route in `server/routes/`
2. Add to main router
3. Update shared types
4. Add frontend integration

## Testing

### Backend Tests
```bash
# Run all tests
npm test

# Run specific test file
npm test -- --testNamePattern="risk"

# Run with coverage
npm test -- --coverage
```

### Frontend Tests
```bash
# Run component tests
npm run test:components

# Run integration tests
npm run test:integration
```

### Test Structure
```
test/
├── setup.ts              # Test configuration
├── auth.spec.ts          # Authentication tests
├── trading.spec.ts       # Trading logic tests
├── risk.spec.ts          # Risk management tests
└── routes.spec.ts        # API endpoint tests
```

## Deployment

### Production Build
```bash
# Build frontend
npm run build

# Build backend
npm run build:server

# Start production server
npm run start
```

### Environment Variables
Ensure all production environment variables are set:
- Database connection strings
- API keys and secrets
- RPC endpoints
- Safety flags

### Monitoring
- Health check endpoint: `/api/health`
- Metrics endpoint: `/api/metrics`
- Log aggregation (configure logging level)

---

# Configuration Reference

## Environment Variables

### Core Settings
| Variable | Default | Description |
|----------|---------|-------------|
| `NODE_ENV` | `development` | Environment mode |
| `PORT` | `8080` | Server port |
| `DATASOURCE` | `MOCK` | Data source (MOCK/REAL) |

### Trading Safety
| Variable | Default | Description |
|----------|---------|-------------|
| `ENABLE_LIVE_TRADING` | `false` | Enable real trading |
| `ENABLE_EXITS` | `false` | Enable automatic exits |
| `DEFAULT_ORDER_NOTIONAL_USD` | `1.10` | Default order size |

### Risk Management
| Variable | Default | Description |
|----------|---------|-------------|
| `maxInventoryPctPerToken` | `0.05` | Max 5% per token |
| `maxTotalPositionsPct` | `0.5` | Max 50% total exposure |
| `circuitBreakerThreshold` | `5` | Losses before circuit breaker |
| `cooldownMin` | `10` | Minutes between trades |

## Risk Configuration

### Position Limits
```typescript
export const DEFAULT_RISK = {
  maxInventoryPctPerToken: 0.05,    // 5% max per token
  maxTotalPositionsPct: 0.5,        // 50% max total
  dailyLossCapPct: 0.5,             // 50% daily loss cap
  flattenOnCap: true,                // Force exit on cap
};
```

### Circuit Breaker
```typescript
export const DEFAULT_RISK_CONFIG = {
  circuitBreakerEnabled: true,
  circuitBreakerThreshold: 5,        // 5 consecutive losses
  circuitBreakerTimeoutMs: 300000,   // 5 minutes timeout
};
```

---

# Troubleshooting

## Common Issues

### 1. Database Connection Errors
```bash
# Check database URL
echo $DATABASE_URL

# Test connection
npm run db:push

# Reset database (development)
npm run db:reset
```

### 2. API Key Issues
```bash
# Verify environment variables
cat .env | grep API

# Test API connection
curl /api/health
```

### 3. Trading Not Working
- Check `ENABLE_LIVE_TRADING` setting
- Verify API keys and vault access
- Check risk management settings
- Review circuit breaker status

### 4. Frontend Not Loading
- Check backend server status
- Verify port configuration
- Check CORS settings
- Review browser console errors

## Debug Mode

Enable debug logging:
```bash
# Set debug environment
DEBUG=* npm run dev

# Or set specific debug flags
DEBUG=engine,risk,api npm run dev
```

## Support

For development questions:
1. Check the codebase documentation
2. Review test files for examples
3. Check GitHub issues
4. Review configuration files

For production issues:
1. Check health endpoints
2. Review error logs
3. Verify environment configuration
4. Test with paper trading first

---

## Quick Commands Reference

```bash
# Development
npm run dev              # Start dev server
npm run build            # Build for production
npm test                 # Run tests

# Database
npm run db:push          # Apply migrations
npm run db:generate      # Generate migrations

# Production
npm run start            # Start production server
npm run check            # Type check
```

---

*This guide covers the essential information for both users and developers. For detailed technical documentation, refer to the inline code comments and type definitions throughout the codebase.*
