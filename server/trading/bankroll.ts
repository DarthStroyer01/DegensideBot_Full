// server/trading/bankroll.ts
import { getPortfolioBalances } from "./adapters/definitive/trading";
import { botState } from "../core/state";

export interface BankrollInfo {
  totalUsd: number;
  availableUsd: number;
  positionsUsd: number;
  lastUpdated: number;
  source: 'definitive' | 'cached' | 'fallback';
}

class BankrollManager {
  private cache: BankrollInfo | null = null;
  private lastFetch = 0;
  private readonly CACHE_TTL_MS = 30000; // 30 seconds cache

  /**
   * Get current bankroll information
   * Uses cached values if recent, otherwise fetches from Definitive
   */
  async getBankroll(): Promise<BankrollInfo> {
    const now = Date.now();
    
    // Return cached value if recent
    if (this.cache && (now - this.lastFetch) < this.CACHE_TTL_MS) {
      return { ...this.cache, source: 'cached' as const };
    }

    try {
      // Fetch from Definitive API
      const portfolio = await getPortfolioBalances();
      
      if (portfolio && typeof portfolio.totalUsd === 'number') {
        const bankroll: BankrollInfo = {
          totalUsd: portfolio.totalUsd,
          availableUsd: portfolio.totalUsd, // Approximate - Definitive doesn't provide exact available balance
          positionsUsd: portfolio.totalUsd, // All funds are in positions for now
          lastUpdated: now,
          source: 'definitive'
        };

        // Update cache
        this.cache = bankroll;
        this.lastFetch = now;

        // Update bot state
        botState.venueCache.totalUsd = portfolio.totalUsd;

        console.log(`[bankroll] Updated: $${portfolio.totalUsd.toFixed(2)} total`);
        return bankroll;

      } else {
        throw new Error('Invalid portfolio data from Definitive');
      }

    } catch (error) {
      console.error('[bankroll] Failed to fetch from Definitive:', error);
      
      // Return cached value if available, otherwise fallback
      if (this.cache) {
        console.log('[bankroll] Using cached bankroll data');
        return { ...this.cache, source: 'cached' as const };
      } else {
        throw new Error('[bankroll] No cached data available and API call failed - cannot provide fallback values');
      }
    }
  }

  /**
   * Get total bankroll value (cached if recent)
   */
  async getTotalUsd(): Promise<number> {
    const bankroll = await this.getBankroll();
    return bankroll.totalUsd;
  }

  /**
   * Get available balance for new trades
   */
  async getAvailableUsd(): Promise<number> {
    const bankroll = await this.getBankroll();
    return bankroll.availableUsd;
  }

  /**
   * Force refresh of bankroll data
   */
  async refresh(): Promise<BankrollInfo> {
    this.cache = null;
    this.lastFetch = 0;
    return this.getBankroll();
  }

  /**
   * Get bankroll summary for monitoring
   */
  async getSummary(): Promise<{
    totalUsd: number;
    availableUsd: number;
    positionsUsd: number;
    utilizationPct: number;
    lastUpdated: number;
    source: string;
  }> {
    const bankroll = await this.getBankroll();
    const utilizationPct = bankroll.totalUsd > 0 ? 
      ((bankroll.positionsUsd / bankroll.totalUsd) * 100) : 0;

    return {
      totalUsd: bankroll.totalUsd,
      availableUsd: bankroll.availableUsd,
      positionsUsd: bankroll.positionsUsd,
      utilizationPct,
      lastUpdated: bankroll.lastUpdated,
      source: bankroll.source
    };
  }
}

// Global bankroll manager instance
export const bankrollManager = new BankrollManager();
