# Degen Side Bot - Backend Implementation Prompt for Cursor AI

You are tasked with implementing a production-ready backend for a crypto trading bot management system. The frontend is already complete and provides a comprehensive dashboard for managing automated cryptocurrency trading operations.

## Project Overview

**Degen Side Bot** is a sophisticated crypto trading bot dashboard that manages "shitcoin-mode" micro-profit trading across multiple blockchain networks. The system features real-time KPI tracking, risk management, pair exploration, analytics, and comprehensive logging.

## Current Architecture

The project uses:
- **Frontend**: React 18 + TypeScript + Vite with TailwindCSS
- **Backend**: Express.js + TypeScript (currently mock data)
- **Database**: PostgreSQL with Drizzle ORM
- **Real-time**: WebSocket connections for live updates
- **State Management**: Zustand + React Query

## Frontend API Contract (Already Implemented)

The frontend expects these API endpoints:

### Core Endpoints
```typescript
GET /api/kpis
// Returns: BotKpis { bankrollUsd, dailyPnlUsd, feesTodayUsd, activePairs, modeCounts }

GET /api/pairs?minVolume=X&maxSpread=Y&chain=Z
// Returns: PairMetrics[] with filtering support

GET /api/pairs/:pairId
// Returns: Single PairMetrics object

GET /api/risk
POST /api/risk
// GET returns current RiskConfig, POST updates it

GET /api/logs?cursor=X
// Returns: { events: OrderEvent[], next?: string }

GET /api/health
// Returns: { status, timestamp, environment }
```

### WebSocket Events
```typescript
// Real-time streaming on WebSocket connection
// Sends: OrderEvent | PairMetrics objects
// Frontend expects live updates for trading events and pair price changes
```

## Data Models (TypeScript Interfaces)

```typescript
interface BotKpis {
  bankrollUsd: number;
  dailyPnlUsd: number;
  feesTodayUsd: number;
  activePairs: number;
  modeCounts: Record<Mode, number>; // RANGE, TREND, PAUSE counts
}

interface PairMetrics {
  pairId: string;           // e.g., "BONK/SOL"
  chain: Chain;             // SOL, ETH, BSC, BASE, ARBITRUM, POLY
  price: number;
  spreadBps: number;        // Basis points
  atrPct: number;          // Average True Range %
  vol24hUsd: number;       // 24h volume in USD
  depth2pctUsd: number;    // Liquidity within 2% of mid
  tokenAgeDays: number;
  projectedNetEdgeBps: number;
  makerFeeBps: number;
  takerFeeBps: number;
  estSlippageBps: number;
  mode: Mode;              // RANGE, TREND, PAUSE
  inventoryUsd: number;    // Current position value
  inventoryCapUsd: number; // Max position limit
  status: 'OK' | 'HOSTILE' | 'COOLDOWN';
}

interface OrderEvent {
  id: string;
  ts: number;              // Timestamp
  type: EventType;         // ORDER_PLACED, FILL, ORDER_CANCELED, etc.
  pairId: string;
  mode: Mode;
  side?: 'bid' | 'ask' | 'buy' | 'sell';
  price?: number;
  size?: number;
  mid?: number;            // Mid-market price
  spreadBps?: number;
  projectedNetEdgeBps?: number;
  feeBps?: number;
  maker?: boolean;
  reason?: string;         // mid_move, ttl, inventory, risk, replace, flatten
  invBefore?: number;      // Inventory before trade
  invAfter?: number;       // Inventory after trade
  pnlAfterFees?: number;   // Profit/loss (only on FILL events)
}

interface RiskConfig {
  maxInventoryPctPerToken: number;  // Max % of bankroll per token
  minEdgeBps: number;              // Minimum edge required to trade
  atrMinPct: number;               // Minimum ATR for pair eligibility
  midMoveBps: number;              // Mid-price move threshold
  quoteTtlMs: number;              // Quote time-to-live
  nLosses: number;                 // Consecutive losses before cooldown
  cooldownMin: number;             // Cooldown duration in minutes
  cancelAckMs: number;             // Cancel acknowledgment timeout
  throughBps: number;              // Throughput limit in bps
  dailyLossCapPct: number;         // Daily loss limit %
  flattenOnCap: boolean;           // Flatten positions on loss cap
  rugKillPct: number;              // Rug pull detection threshold
  rugWindowMin: number;            // Rug detection window
}
```

## Implementation Requirements

### Phase 1: Core API Infrastructure
1. **Database Schema Design**
   - Create tables for: trading_pairs, order_events, risk_configs, bot_states, user_sessions
   - Use Drizzle ORM for schema definition and migrations
   - Implement proper indexing for time-series data (order_events)
   - Add constraints and relationships

2. **API Route Implementation**
   - Replace mock data with real database queries
   - Implement proper error handling and validation
   - Add request logging and rate limiting
   - Ensure type safety with Zod validation

3. **WebSocket Real-time System**
   - Implement WebSocket server for live updates
   - Create event broadcasting system for trading events
   - Handle client connection management
   - Implement heartbeat and reconnection logic

### Phase 2: Trading Logic Integration
1. **External API Integration**
   - Integrate with DEX APIs (Dexscreener, Jupiter, 1inch)
   - Implement price feed aggregation
   - Add blockchain RPC connections (Solana, Ethereum, etc.)
   - Create fallback mechanisms for API failures

2. **Risk Management System**
   - Implement dynamic risk calculation engine
   - Create position sizing algorithms
   - Add real-time risk monitoring
   - Implement automatic position flattening

3. **Trading Engine Core**
   - Create order execution system
   - Implement spread calculation algorithms
   - Add inventory management
   - Create P&L calculation engine

### Phase 3: Advanced Features
1. **Analytics Engine**
   - Implement performance metrics calculation
   - Create historical data aggregation
   - Add trade analysis algorithms
   - Generate heatmap data for frontend

2. **Monitoring & Alerting**
   - Add health check systems
   - Implement error monitoring
   - Create performance metrics collection
   - Add notification system (webhooks, email)

## Current File Structure

```
server/
├── index.ts          # Express server entry point
├── routes.ts         # API routes (currently mock)
├── storage.ts        # Storage interface
└── vite.ts          # Vite development server integration

shared/
└── schema.ts        # Drizzle database schemas

client/src/
├── lib/api.ts       # Frontend API client
├── types/index.ts   # TypeScript interfaces
└── config.ts        # Configuration settings
```

## Key Integration Points

1. **Configuration System**
   - The frontend expects `DATASOURCE: 'MOCK' | 'REAL'` config flag
   - Switch between mock and real APIs based on environment
   - WebSocket URL configuration for real-time connections

2. **Error Handling**
   - Frontend has comprehensive error UI components
   - Return consistent error format: `{ message: string, code?: string }`
   - Handle network timeouts and retries gracefully

3. **Real-time Updates**
   - Frontend subscribes to WebSocket for live trading events
   - Expects frequent pair price updates (every 2-5 seconds)
   - Order events should be broadcast immediately

4. **Performance Requirements**
   - API responses should be under 200ms for dashboard KPIs
   - WebSocket updates should have minimal latency
   - Support for filtering large datasets (thousands of pairs)

## Security Considerations

1. **API Security**
   - Implement proper authentication/authorization
   - Add CORS configuration for frontend domains
   - Validate all input parameters with Zod schemas
   - Rate limit endpoints to prevent abuse

2. **Trading Security**
   - Implement position limits and safeguards
   - Add manual kill switch functionality
   - Create audit logs for all trading actions
   - Implement emergency stop mechanisms

## Development Priorities

1. **Start with**: Database schema, basic API endpoints, WebSocket setup
2. **Then implement**: External API integrations, basic trading logic
3. **Finally add**: Advanced analytics, monitoring, security features

## Testing Strategy

- Unit tests for trading logic and risk calculations
- Integration tests for external API connections  
- WebSocket connection testing
- Performance testing for high-frequency updates
- Frontend/backend integration testing

## Deployment Considerations

- Environment-based configuration (dev/staging/prod)
- Database migration system
- Logging and monitoring setup
- Containerization support
- CI/CD pipeline integration

---

**Note**: The frontend is production-ready and expects these exact API contracts. Focus on implementing robust, scalable backend services that can handle real trading workloads while maintaining the expected interface contracts.