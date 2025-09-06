// server/routes/monitoring.ts
import { Router } from 'express';
import { bankrollManager } from '../trading/bankroll';
import { positionBook, getPositionSummary, reconcilePositions } from '../trading/position';
import { recoveryManager } from '../trading/recovery';
import { riskManager } from '../trading/risk';
import { botState } from '../core/state';
import { cfg } from '../core/config';

const router = Router();

/**
 * GET /api/monitoring/status
 * Real-time bot status and health
 */
router.get('/status', async (req, res) => {
  try {
    const bankroll = await bankrollManager.getBankroll();
    const recoveryStatus = recoveryManager.getStatus();
    const positionSummary = getPositionSummary();
    
    const status = {
      timestamp: new Date().toISOString(),
      bot: {
        status: recoveryStatus.isInRecoveryMode ? 'RECOVERY' : 'HEALTHY',
        uptime: Date.now() - (botState.startTime || Date.now()),
        mode: cfg.safety.enableLiveTrading ? 'LIVE' : 'PAPER',
        tradingEnabled: !recoveryStatus.shouldSkipTrading,
        consecutiveFailures: recoveryStatus.consecutiveFailures,
        timeInRecovery: recoveryStatus.timeInRecovery
      },
      bankroll: {
        totalUsd: bankroll.totalUsd,
        availableUsd: bankroll.availableUsd,
        positionsUsd: bankroll.positionsUsd,
        source: bankroll.source,
        lastUpdated: bankroll.lastUpdated
      },
      positions: {
        totalCount: positionSummary.totalPositions,
        totalValueUsd: positionSummary.totalValueUsd,
        positions: positionSummary.positions
      },
      risk: {
        currentBankrollUsd: riskManager.getCurrentBankroll(),
        dailyPnLUsd: riskManager.getDailyPnL(),
        totalPnLUsd: riskManager.getTotalPnL(),
        positionCount: riskManager.getPositionCount(),
        maxDrawdownPct: riskManager.getMaxDrawdownPct()
      },
      system: {
        memoryUsage: process.memoryUsage(),
        cpuUsage: process.cpuUsage(),
        nodeVersion: process.version,
        platform: process.platform
      }
    };

    res.json(status);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/monitoring/positions
 * Detailed position information
 */
router.get('/positions', async (req, res) => {
  try {
    const positionSummary = getPositionSummary();
    const bankroll = await bankrollManager.getBankroll();
    
    const positions = {
      timestamp: new Date().toISOString(),
      totalValueUsd: positionSummary.totalValueUsd,
      totalCount: positionSummary.totalPositions,
      bankrollUsd: bankroll.totalUsd,
      utilizationPct: bankroll.totalUsd > 0 ? (positionSummary.totalValueUsd / bankroll.totalUsd) * 100 : 0,
      positions: positionSummary.positions.map(pos => ({
        ...pos,
        concentrationPct: bankroll.totalUsd > 0 ? (pos.valueUsd / bankroll.totalUsd) * 100 : 0
      }))
    };

    res.json(positions);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/monitoring/risk
 * Risk metrics and limits
 */
router.get('/risk', async (req, res) => {
  try {
    const bankroll = await bankrollManager.getBankroll();
    const riskState = riskManager.getState();
    
    const risk = {
      timestamp: new Date().toISOString(),
      bankroll: {
        totalUsd: bankroll.totalUsd,
        availableUsd: bankroll.availableUsd,
        utilizationPct: bankroll.totalUsd > 0 ? (bankroll.positionsUsd / bankroll.totalUsd) * 100 : 0
      },
      limits: {
        maxPositionSizeUsd: riskState.maxPositionSizeUsd,
        maxDailyLossUsd: riskState.maxDailyLossUsd,
        maxDrawdownPct: riskState.maxDrawdownPct,
        maxInventoryPctPerToken: cfg.trading?.maxInventoryPctPerToken || 0.3
      },
      current: {
        totalPositionsUsd: riskState.totalPositionsUsd,
        positionCount: riskState.positionCount,
        dailyPnLUsd: riskState.dailyPnLUsd,
        totalPnLUsd: riskState.totalPnLUsd,
        maxDrawdownPct: riskState.maxDrawdownPct
      },
      tokenConcentrations: Object.entries(riskState.positionsByToken).map(([token, value]) => ({
        token,
        valueUsd: value,
        concentrationPct: bankroll.totalUsd > 0 ? (value / bankroll.totalUsd) * 100 : 0
      }))
    };

    res.json(risk);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/monitoring/trading
 * Trading activity and performance
 */
router.get('/trading', async (req, res) => {
  try {
    const trading = {
      timestamp: new Date().toISOString(),
      config: {
        mode: cfg.safety.enableLiveTrading ? 'LIVE' : 'PAPER',
        defaultOrderNotionalUsd: cfg.trading.defaultOrderNotionalUsd,
        engineMinNotionalUsd: cfg.trading.engineMinNotionalUsd,
        maxInventoryPctPerToken: cfg.trading?.maxInventoryPctPerToken || 0.3
      },
      activity: {
        lastTradeTime: botState.lastTradeTime || null,
        tradesToday: botState.tradesToday || 0,
        totalTrades: botState.totalTrades || 0,
        successfulTrades: botState.successfulTrades || 0,
        failedTrades: botState.failedTrades || 0
      },
      performance: {
        winRate: botState.totalTrades > 0 ? (botState.successfulTrades / botState.totalTrades) * 100 : 0,
        avgTradeSizeUsd: botState.totalTrades > 0 ? (botState.totalVolumeUsd || 0) / botState.totalTrades : 0,
        totalVolumeUsd: botState.totalVolumeUsd || 0
      },
      telemetry: botState.telemetry
    };

    res.json(trading);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/monitoring/errors
 * Recent errors and recovery status
 */
router.get('/errors', async (req, res) => {
  try {
    const recoveryStatus = recoveryManager.getStatus();
    const recentErrors = recoveryManager.getRecentErrors(20);
    
    const errors = {
      timestamp: new Date().toISOString(),
      recovery: {
        isInRecoveryMode: recoveryStatus.isInRecoveryMode,
        consecutiveFailures: recoveryStatus.consecutiveFailures,
        timeInRecovery: recoveryStatus.timeInRecovery,
        lastRecoveryAttempt: recoveryStatus.lastRecoveryAttempt
      },
      recentErrors: recentErrors.map(error => ({
        timestamp: error.split(':')[0],
        context: error.split('[')[1]?.split(']')[0] || 'UNKNOWN',
        message: error.split('] ')[1] || error
      }))
    };

    res.json(errors);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/monitoring/reconcile
 * Force position reconciliation
 */
router.post('/reconcile', async (req, res) => {
  try {
    console.log('[monitoring] Manual position reconciliation triggered');
    const reconciliation = await reconcilePositions();
    
    res.json({
      timestamp: new Date().toISOString(),
      success: true,
      reconciliation
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/monitoring/emergency-stop
 * Emergency stop trading
 */
router.post('/emergency-stop', async (req, res) => {
  try {
    console.log('[monitoring] EMERGENCY STOP triggered via API');
    process.env.BOT_PAUSED = 'true';
    
    res.json({
      timestamp: new Date().toISOString(),
      success: true,
      message: 'Trading stopped. Set BOT_PAUSED=false to resume.'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/monitoring/resume
 * Resume trading
 */
router.post('/resume', async (req, res) => {
  try {
    console.log('[monitoring] Trading resume triggered via API');
    process.env.BOT_PAUSED = 'false';
    
    res.json({
      timestamp: new Date().toISOString(),
      success: true,
      message: 'Trading resumed.'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
