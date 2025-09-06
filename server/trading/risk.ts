// server/trading/risk.ts
import { cfg } from "../core/config";
import { isBaseAssetAny } from "../core/config/risk";
import { computeBankroll, computeExposure, availableToDeploy, logRiskCalculation, type Position as RiskPosition } from "../core/risk/exposure";

/** Risk management configuration */
export interface RiskConfig {
  // Position sizing
  maxPositionSizeUsd: number;           // Maximum position size in USD
  maxPositionSizePct: number;           // Maximum position as % of bankroll
  maxTotalPositionsUsd: number;         // Maximum total positions in USD
  maxTotalPositionsPct: number;         // Maximum total positions as % of bankroll
  
  // Drawdown protection
  maxDailyDrawdownPct: number;          // Maximum daily drawdown %
  maxTotalDrawdownPct: number;          // Maximum total drawdown %
  emergencyStopPct: number;             // Emergency stop drawdown %
  
  // Trading limits
  maxTradesPerHour: number;             // Maximum trades per hour
  maxTradesPerDay: number;              // Maximum trades per day
  minTimeBetweenTradesMs: number;       // Minimum time between trades
  
  // Volatility limits
  maxPriceImpactBps: number;            // Maximum price impact in basis points
  maxSlippageBps: number;               // Maximum slippage in basis points
  
  // Circuit breakers
  circuitBreakerEnabled: boolean;       // Enable circuit breaker
  circuitBreakerThreshold: number;      // Number of consecutive losses
  circuitBreakerTimeoutMs: number;      // Time to wait before resuming
}

/** Risk state tracking */
export interface RiskState {
  // Current positions
  totalPositionsUsd: number;
  positionCount: number;
  
  // Per-token position tracking
  positionsByToken: Record<string, number>; // token -> USD value
  
  // PnL tracking
  dailyPnLUsd: number;
  totalPnLUsd: number;
  startingBankrollUsd: number;
  currentBankrollUsd: number;
  
  // Trade tracking
  tradesThisHour: number;
  tradesThisDay: number;
  lastTradeTime: number;
  
  // Circuit breaker
  consecutiveLosses: number;
  circuitBreakerOpen: boolean;
  circuitBreakerOpenTime: number;
  
  // Daily reset tracking
  lastDailyReset: number;
}

/** Risk check result */
export interface RiskCheckResult {
  allowed: boolean;
  reason?: string;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'EMERGENCY';
}

/** Default risk configuration */
export const DEFAULT_RISK_CONFIG: RiskConfig = {
  // Position sizing
  maxPositionSizeUsd: 0,                // Will be calculated dynamically based on bankroll
  maxPositionSizePct: 0.1,              // 10% max per position
  maxTotalPositionsUsd: 0,              // Will be calculated dynamically based on bankroll
  maxTotalPositionsPct: 0.5,            // 50% max total positions
  
  // Drawdown protection
  maxDailyDrawdownPct: 0.05,            // 5% max daily drawdown
  maxTotalDrawdownPct: 0.15,            // 15% max total drawdown
  emergencyStopPct: 0.25,               // 25% emergency stop
  
  // Trading limits
  maxTradesPerHour: 10,                 // 10 trades per hour
  maxTradesPerDay: 50,                  // 50 trades per day
  minTimeBetweenTradesMs: 60000,        // 1 minute between trades
  
  // Volatility limits
  maxPriceImpactBps: 100,               // 1% max price impact
  maxSlippageBps: 50,                   // 0.5% max slippage
  
  // Circuit breakers
  circuitBreakerEnabled: true,
  circuitBreakerThreshold: 5,           // 5 consecutive losses
  circuitBreakerTimeoutMs: 300000,      // 5 minutes timeout
};

/** Risk manager class */
export class RiskManager {
  private config: RiskConfig;
  private state: RiskState;
  
  constructor(config: Partial<RiskConfig> = {}) {
    this.config = { ...DEFAULT_RISK_CONFIG, ...config };
    this.state = this.initializeState();
  }
  
  /** Initialize risk state */
  private initializeState(): RiskState {
    const now = Date.now();
    return {
      totalPositionsUsd: 0,
      positionCount: 0,
      positionsByToken: {}, // Track positions per token
      dailyPnLUsd: 0,
      totalPnLUsd: 0,
      startingBankrollUsd: 0, // Will be set by updateBankroll()
      currentBankrollUsd: 0,
      tradesThisHour: 0,
      tradesThisDay: 0,
      lastTradeTime: 0,
      consecutiveLosses: 0,
      circuitBreakerOpen: false,
      circuitBreakerOpenTime: 0,
      lastDailyReset: now,
    };
  }
  
  /** Update bankroll */
  updateBankroll(bankrollUsd: number): void {
    this.state.currentBankrollUsd = bankrollUsd;
    if (this.state.startingBankrollUsd === 0) {
      this.state.startingBankrollUsd = bankrollUsd;
    }
  }
  
  /** Update position information */
  updatePositions(totalPositionsUsd: number, positionCount: number): void {
    this.state.totalPositionsUsd = totalPositionsUsd;
    this.state.positionCount = positionCount;
  }
  
  /** Update per-token position tracking */
  updateTokenPosition(tokenSymbol: string, positionValueUsd: number): void {
    this.state.positionsByToken[tokenSymbol] = positionValueUsd;
    
    // Debug logging for concentration tracking
    const concentration = this.getTokenConcentration(tokenSymbol);
    console.log(`[risk] Token position updated: ${tokenSymbol} = $${positionValueUsd.toFixed(2)} (${(concentration * 100).toFixed(2)}% of bankroll)`);
  }
  
  /** Get current token concentration */
  getTokenConcentration(tokenSymbol: string): number {
    const tokenValue = this.state.positionsByToken[tokenSymbol] || 0;
    return tokenValue / this.state.currentBankrollUsd;
  }

  /** Get current bankroll */
  getCurrentBankroll(): number {
    return this.state.currentBankrollUsd;
  }

  /** Get daily PnL */
  getDailyPnL(): number {
    return this.state.dailyPnLUsd;
  }

  /** Get total PnL */
  getTotalPnL(): number {
    return this.state.totalPnLUsd;
  }

  /** Get position count */
  getPositionCount(): number {
    return this.state.positionCount;
  }

  /** Get max drawdown percentage */
  getMaxDrawdownPct(): number {
    return this.state.maxDrawdownPct;
  }
  
  /** Record a trade */
  recordTrade(pnlUsd: number): void {
    const now = Date.now();
    
    // Update trade counts
    this.state.tradesThisHour++;
    this.state.tradesThisDay++;
    this.state.lastTradeTime = now;
    
    // Update PnL
    this.state.dailyPnLUsd += pnlUsd;
    this.state.totalPnLUsd += pnlUsd;
    this.state.currentBankrollUsd += pnlUsd;
    
    // Update consecutive losses for circuit breaker
    if (pnlUsd < 0) {
      this.state.consecutiveLosses++;
      if (this.config.circuitBreakerEnabled && 
          this.state.consecutiveLosses >= this.config.circuitBreakerThreshold) {
        this.state.circuitBreakerOpen = true;
        this.state.circuitBreakerOpenTime = now;
        console.error(`[risk] Circuit breaker opened after ${this.state.consecutiveLosses} consecutive losses`);
      }
    } else {
      this.state.consecutiveLosses = 0;
    }
    
    // Check for daily reset
    this.checkDailyReset();
  }
  
  /** Check if daily reset is needed */
  private checkDailyReset(): void {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    
    if (now - this.state.lastDailyReset >= dayMs) {
      this.state.dailyPnLUsd = 0;
      this.state.tradesThisDay = 0;
      this.state.lastDailyReset = now;
      console.log('[risk] Daily reset completed');
    }
  }
  
  /** Check if a trade is allowed */
  checkTradeAllowed(
    positionSizeUsd: number,
    priceImpactBps: number,
    slippageBps: number,
    tokenSymbol?: string // Add token symbol for concentration checking
  ): RiskCheckResult {
    const now = Date.now();
    
    // Check circuit breaker
    if (this.state.circuitBreakerOpen) {
      if (now - this.state.circuitBreakerOpenTime < this.config.circuitBreakerTimeoutMs) {
        return {
          allowed: false,
          reason: `Circuit breaker open (${this.state.consecutiveLosses} consecutive losses)`,
          riskLevel: 'EMERGENCY'
        };
      } else {
        // Reset circuit breaker
        this.state.circuitBreakerOpen = false;
        this.state.consecutiveLosses = 0;
        console.log('[risk] Circuit breaker reset');
      }
    }
    
    // Check emergency stop
    const totalDrawdownPct = (this.state.startingBankrollUsd - this.state.currentBankrollUsd) / this.state.startingBankrollUsd;
    if (totalDrawdownPct >= this.config.emergencyStopPct) {
      return {
        allowed: false,
        reason: `Emergency stop: ${(totalDrawdownPct * 100).toFixed(2)}% drawdown >= ${(this.config.emergencyStopPct * 100).toFixed(2)}%`,
        riskLevel: 'EMERGENCY'
      };
    }
    
    // Check daily drawdown
    const dailyDrawdownPct = -this.state.dailyPnLUsd / this.state.startingBankrollUsd;
    if (dailyDrawdownPct >= this.config.maxDailyDrawdownPct) {
      return {
        allowed: false,
        reason: `Daily drawdown limit: ${(dailyDrawdownPct * 100).toFixed(2)}% >= ${(this.config.maxDailyDrawdownPct * 100).toFixed(2)}%`,
        riskLevel: 'HIGH'
      };
    }
    
    // Check total drawdown
    if (totalDrawdownPct >= this.config.maxTotalDrawdownPct) {
      return {
        allowed: false,
        reason: `Total drawdown limit: ${(totalDrawdownPct * 100).toFixed(2)}% >= ${(this.config.maxTotalDrawdownPct * 100).toFixed(2)}%`,
        riskLevel: 'HIGH'
      };
    }
    
    // Check position size limits
    // Check position size (dynamic calculation)
    const maxPositionSizeUsd = this.state.currentBankrollUsd * this.config.maxPositionSizePct;
    if (positionSizeUsd > maxPositionSizeUsd) {
      return {
        allowed: false,
        reason: `Position size too large: $${positionSizeUsd} > $${maxPositionSizeUsd.toFixed(2)} (${(this.config.maxPositionSizePct * 100).toFixed(1)}% of bankroll)`,
        riskLevel: 'HIGH'
      };
    }
    
    const positionSizePct = positionSizeUsd / this.state.currentBankrollUsd;
    if (positionSizePct > this.config.maxPositionSizePct) {
      return {
        allowed: false,
        reason: `Position size % too large: ${(positionSizePct * 100).toFixed(2)}% > ${(this.config.maxPositionSizePct * 100).toFixed(2)}%`,
        riskLevel: 'HIGH'
      };
    }
    
    // Check total positions using new base asset logic
    const currentExposure = this.state.totalPositionsUsd; // This is now only non-base positions
    const newExposure = currentExposure + positionSizeUsd;
    const maxExposureUsd = this.state.currentBankrollUsd * this.config.maxTotalPositionsPct;
    
    if (newExposure > maxExposureUsd) {
      return {
        allowed: false,
        reason: `Total exposure too large: $${newExposure.toFixed(2)} > $${maxExposureUsd.toFixed(2)} (${(this.config.maxTotalPositionsPct * 100).toFixed(1)}% of bankroll)`,
        riskLevel: 'HIGH'
      };
    }
    
    const totalExposurePct = newExposure / this.state.currentBankrollUsd;
    if (totalExposurePct > this.config.maxTotalPositionsPct) {
      return {
        allowed: false,
        reason: `Total exposure % too large: ${(totalExposurePct * 100).toFixed(2)}% > ${(this.config.maxTotalPositionsPct * 100).toFixed(2)}%`,
        riskLevel: 'HIGH'
      };
    }
    
    // Check per-token concentration limits
    if (tokenSymbol) {
      const currentTokenValue = this.state.positionsByToken[tokenSymbol] || 0;
      const newTokenValue = currentTokenValue + positionSizeUsd;
      const tokenConcentrationPct = newTokenValue / this.state.currentBankrollUsd;
      
      // Get maxInventoryPctPerToken from config (default 30%)
      const maxTokenPct = cfg.trading?.maxInventoryPctPerToken || 0.3;
      
      if (tokenConcentrationPct > maxTokenPct) {
        return {
          allowed: false,
          reason: `Token concentration too high: ${tokenSymbol} would be ${(tokenConcentrationPct * 100).toFixed(2)}% > ${(maxTokenPct * 100).toFixed(2)}% of bankroll`,
          riskLevel: 'HIGH'
        };
      }
    }
    
    // Check trading frequency
    if (this.state.tradesThisHour >= this.config.maxTradesPerHour) {
      return {
        allowed: false,
        reason: `Too many trades this hour: ${this.state.tradesThisHour} >= ${this.config.maxTradesPerHour}`,
        riskLevel: 'MEDIUM'
      };
    }
    
    if (this.state.tradesThisDay >= this.config.maxTradesPerDay) {
      return {
        allowed: false,
        reason: `Too many trades today: ${this.state.tradesThisDay} >= ${this.config.maxTradesPerDay}`,
        riskLevel: 'MEDIUM'
      };
    }
    
    if (now - this.state.lastTradeTime < this.config.minTimeBetweenTradesMs) {
      return {
        allowed: false,
        reason: `Trading too frequently: ${Math.round((now - this.state.lastTradeTime) / 1000)}s < ${this.config.minTimeBetweenTradesMs / 1000}s`,
        riskLevel: 'MEDIUM'
      };
    }
    
    // Check volatility limits
    if (priceImpactBps > this.config.maxPriceImpactBps) {
      return {
        allowed: false,
        reason: `Price impact too high: ${priceImpactBps} bps > ${this.config.maxPriceImpactBps} bps`,
        riskLevel: 'MEDIUM'
      };
    }
    
    if (slippageBps > this.config.maxSlippageBps) {
      return {
        allowed: false,
        reason: `Slippage too high: ${slippageBps} bps > ${this.config.maxSlippageBps} bps`,
        riskLevel: 'MEDIUM'
      };
    }
    
    return {
      allowed: true,
      riskLevel: 'LOW'
    };
  }
  
  /** Get current risk state */
  getState(): RiskState {
    return { ...this.state };
  }
  
  /** Get risk summary for logging */
  getRiskSummary(): string {
    const totalDrawdownPct = (this.state.startingBankrollUsd - this.state.currentBankrollUsd) / this.state.startingBankrollUsd;
    const dailyDrawdownPct = -this.state.dailyPnLUsd / this.state.startingBankrollUsd;
    
    return `Risk Summary: Bankroll=$${this.state.currentBankrollUsd.toFixed(2)}, ` +
           `Positions=$${this.state.totalPositionsUsd.toFixed(2)} (${this.state.positionCount}), ` +
           `Daily PnL=$${this.state.dailyPnLUsd.toFixed(2)} (${(dailyDrawdownPct * 100).toFixed(2)}%), ` +
           `Total PnL=$${this.state.totalPnLUsd.toFixed(2)} (${(totalDrawdownPct * 100).toFixed(2)}%), ` +
           `Trades=${this.state.tradesThisDay}/${this.config.maxTradesPerDay}, ` +
           `Circuit Breaker=${this.state.circuitBreakerOpen ? 'OPEN' : 'CLOSED'}`;
  }
  
  /** Get current positions for API */
  getPositions(): Record<string, number> {
    return { ...this.state.positionsByToken };
  }
  
  /** Get current bankroll for API */
  getBankroll(): { current: number; starting: number; totalPnL: number; dailyPnL: number } {
    return {
      current: this.state.currentBankrollUsd,
      starting: this.state.startingBankrollUsd,
      totalPnL: this.state.totalPnLUsd,
      dailyPnL: this.state.dailyPnLUsd
    };
  }

  /**
   * Force sync risk manager with current portfolio positions
   */
  async syncWithPortfolio(): Promise<void> {
    console.log('[risk] Force syncing risk manager with current portfolio...');
    
    try {
      // Get current portfolio positions
      const { getPortfolioBalances } = await import('./adapters/definitive/trading');
      const portfolio = await getPortfolioBalances();
      
      if (!portfolio || !Array.isArray(portfolio.items)) {
        console.warn('[risk] No portfolio data available for sync');
        return;
      }

      // Clear existing position tracking
      this.state.positionsByToken = {};
      this.state.totalPositionsUsd = 0;
      this.state.positionCount = 0;

      let cashNotional = 0;
      const riskPositions: RiskPosition[] = [];

      // Sync each position
      for (const item of portfolio.items) {
        if (!item.symbol || !item.usdValue || item.usdValue <= 0) {
          continue;
        }

                 // Check if this is a base asset (by mint address or symbol)
         // Handle missing asset data gracefully
         const assetAddress = item.asset?.address || '';
         const symbol = item.symbol || '';
         const isBase = isBaseAssetAny('solana', assetAddress, symbol);
        
        if (isBase) {
          // Base assets are treated as cash, not trading positions
          cashNotional += item.usdValue;
                     console.log(`[risk] Ignoring base asset in exposure: ${item.symbol} (mint=${assetAddress || 'undefined'}, notional=$${item.usdValue.toFixed(2)})`);
        } else {
          // Non-base assets are trading positions
          this.state.positionsByToken[item.symbol] = item.usdValue;
          this.state.totalPositionsUsd += item.usdValue;
          this.state.positionCount++;

                     riskPositions.push({
             chainId: 'solana',
             baseMint: assetAddress,
             symbol: symbol,
             notional: item.usdValue
           });

          const concentration = this.getTokenConcentration(item.symbol);
          console.log(`[risk] Synced: ${item.symbol} = $${item.usdValue.toFixed(2)} (${(concentration * 100).toFixed(2)}% of bankroll)`);
        }
      }

      // Update bankroll calculation using new logic
      const bankroll = computeBankroll(riskPositions, cashNotional);
      const exposure = computeExposure(riskPositions);
      const avail = availableToDeploy({ 
        positions: riskPositions, 
        cashNotional, 
        capPct: this.config.maxTotalPositionsPct 
      });

      // Update state with new calculations
      this.state.currentBankrollUsd = bankroll;
      this.state.totalPositionsUsd = exposure; // Only non-base positions

      console.log(`[risk] Portfolio sync complete: ${this.state.positionCount} trading positions, $${this.state.totalPositionsUsd.toFixed(2)} exposure, $${cashNotional.toFixed(2)} cash, $${bankroll.toFixed(2)} bankroll`);
      console.log(`[risk] Available to deploy: $${avail.toFixed(2)} (${(this.config.maxTotalPositionsPct * 100).toFixed(0)}% cap)`);

    } catch (error) {
      console.error('[risk] Portfolio sync failed:', error);
    }
  }
}

// Global risk manager instance
export const riskManager = new RiskManager();
