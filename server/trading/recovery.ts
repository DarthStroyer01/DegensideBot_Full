// server/trading/recovery.ts
import { bankrollManager } from "./bankroll";
import { positionBook, reconcilePositions } from "./position";
import { botState } from "../core/state";

export interface RecoveryState {
  lastRecoveryAttempt: number;
  consecutiveFailures: number;
  isInRecoveryMode: boolean;
  recoveryStartTime: number;
  errors: string[];
}

class RecoveryManager {
  private state: RecoveryState = {
    lastRecoveryAttempt: 0,
    consecutiveFailures: 0,
    isInRecoveryMode: false,
    recoveryStartTime: 0,
    errors: []
  };

  private readonly MAX_CONSECUTIVE_FAILURES = 10; // Increased from 5 to be less sensitive
  private readonly RECOVERY_COOLDOWN_MS = 30000; // Reduced from 60s to 30s
  private readonly MAX_RECOVERY_TIME_MS = 120000; // Reduced from 5min to 2min

  /**
   * Record a trading error and potentially trigger recovery
   */
  recordError(error: string, context: string): void {
    const now = Date.now();
    this.state.errors.push(`${now}: [${context}] ${error}`);
    
    // Keep only last 100 errors
    if (this.state.errors.length > 100) {
      this.state.errors = this.state.errors.slice(-100);
    }

    // Classify errors to avoid treating API issues as critical failures
    const isApiError = error.includes('500') || error.includes('Internal server error') || 
                      error.includes('rate limit') || error.includes('timeout');
    const isVenueError = error.includes('VenueUnavailable') || error.includes('Circuit breaker');
    
    // Only count non-API errors as failures (API errors are temporary)
    if (!isApiError && !isVenueError) {
      this.state.consecutiveFailures++;
      console.error(`[recovery] Critical error recorded: ${error} (context: ${context})`);
      console.error(`[recovery] Consecutive failures: ${this.state.consecutiveFailures}`);
    } else {
      console.warn(`[recovery] API/Venue error (not counting as failure): ${error} (context: ${context})`);
    }

    // Trigger recovery if threshold reached
    if (this.state.consecutiveFailures >= this.MAX_CONSECUTIVE_FAILURES) {
      this.triggerRecovery();
    }
  }

  /**
   * Record a successful operation and reset failure count
   */
  recordSuccess(): void {
    if (this.state.consecutiveFailures > 0) {
      console.log(`[recovery] Success recorded, resetting failure count from ${this.state.consecutiveFailures}`);
      this.state.consecutiveFailures = 0;
    }
  }

  /**
   * Trigger recovery mode
   */
  private triggerRecovery(): void {
    const now = Date.now();
    
    // Check cooldown
    if (now - this.state.lastRecoveryAttempt < this.RECOVERY_COOLDOWN_MS) {
      console.log('[recovery] Recovery cooldown active, skipping');
      return;
    }

    console.warn(`[recovery] 🚨 RECOVERY MODE TRIGGERED - ${this.state.consecutiveFailures} consecutive failures`);
    
    this.state.isInRecoveryMode = true;
    this.state.recoveryStartTime = now;
    this.state.lastRecoveryAttempt = now;

    // Perform recovery steps
    this.performRecovery();
  }

  /**
   * Perform recovery steps
   */
  private async performRecovery(): Promise<void> {
    try {
      console.log('[recovery] Starting recovery sequence...');

      // Step 1: Refresh bankroll data
      console.log('[recovery] Step 1: Refreshing bankroll data...');
      await bankrollManager.refresh();

      // Step 2: Reconcile positions
      console.log('[recovery] Step 2: Reconciling positions...');
      const reconciliation = await reconcilePositions();
      
      if (reconciliation.synced > 0) {
        console.log(`[recovery] ✅ Position reconciliation: ${reconciliation.synced} positions synced`);
      }
      if (reconciliation.discrepancies.length > 0) {
        console.warn(`[recovery] ⚠️  Position discrepancies: ${reconciliation.discrepancies.length} found`);
      }

      // Step 3: Reset bot state
      console.log('[recovery] Step 3: Resetting bot state...');
      this.resetBotState();

      // Step 4: Clear error state
      console.log('[recovery] Step 4: Clearing error state...');
      this.state.consecutiveFailures = 0;
      this.state.isInRecoveryMode = false;
      this.state.errors = [];

      console.log('[recovery] ✅ Recovery sequence completed successfully');

    } catch (error) {
      console.error('[recovery] ❌ Recovery sequence failed:', error);
      this.state.errors.push(`Recovery failed: ${error}`);
      
      // Stay in recovery mode if recovery itself fails
      this.state.isInRecoveryMode = true;
    }
  }

  /**
   * Reset bot state to safe defaults
   */
  private resetBotState(): void {
    // Reset venue cache
    botState.venueCache = {
      totalUsd: 0,
      lastUpdate: 0
    };

    // Reset telemetry
    botState.telemetry = {
      rejects: {
        depth: { sol: 0, eth: 0 },
        atr: { sol: 0, eth: 0 },
        slippage: { sol: 0, eth: 0 },
        edge: { sol: 0, eth: 0 }
      }
    };

    console.log('[recovery] Bot state reset to safe defaults');
  }

  /**
   * Check if system is in recovery mode
   */
  isInRecoveryMode(): boolean {
    const now = Date.now();
    
    // Auto-exit recovery mode after timeout
    if (this.state.isInRecoveryMode && 
        (now - this.state.recoveryStartTime) > this.MAX_RECOVERY_TIME_MS) {
      console.log('[recovery] Auto-exiting recovery mode after timeout');
      this.state.isInRecoveryMode = false;
    }

    return this.state.isInRecoveryMode;
  }

  /**
   * Get recovery status for monitoring
   */
  getStatus(): RecoveryState & {
    shouldSkipTrading: boolean;
    timeInRecovery: number;
  } {
    const now = Date.now();
    const timeInRecovery = this.state.isInRecoveryMode ? 
      (now - this.state.recoveryStartTime) : 0;

    return {
      ...this.state,
      shouldSkipTrading: this.isInRecoveryMode(),
      timeInRecovery
    };
  }

  /**
   * Force manual recovery
   */
  async forceRecovery(): Promise<void> {
    console.log('[recovery] Manual recovery triggered');
    this.state.consecutiveFailures = this.MAX_CONSECUTIVE_FAILURES;
    this.triggerRecovery();
  }

  /**
   * Manually reset recovery mode (for admin use)
   */
  resetRecoveryMode(): void {
    console.log('[recovery] Manually resetting recovery mode');
    this.state.isInRecoveryMode = false;
    this.state.consecutiveFailures = 0;
    this.state.recoveryStartTime = 0;
  }

  /**
   * Get recent errors for debugging
   */
  getRecentErrors(count: number = 10): string[] {
    return this.state.errors.slice(-count);
  }
}

// Global recovery manager instance
export const recoveryManager = new RecoveryManager();

/**
 * Wrapper function to handle errors with recovery
 */
export async function withRecovery<T>(
  operation: () => Promise<T>,
  context: string
): Promise<T | null> {
  try {
    const result = await operation();
    recoveryManager.recordSuccess();
    return result;
  } catch (error) {
    recoveryManager.recordError(error instanceof Error ? error.message : String(error), context);
    
    // Skip trading if in recovery mode
    if (recoveryManager.isInRecoveryMode()) {
      console.log(`[recovery] Skipping ${context} due to recovery mode`);
      return null;
    }
    
    throw error;
  }
}
