import type { Express, Request, Response } from "express";
import { db } from "../db/drizzle";
import { botStates, orderEvents, tradingPairs } from "../db/schema";
import { desc, eq, sql, and, gte, inArray } from "drizzle-orm";
import { botState } from "../core/state";

export function registerKpiRoutes(app: Express) {
  app.get("/api/kpis", async (_req: Request, res: Response) => {
    // Get real-time bankroll from Definitive API
    const { bankrollManager } = await import('../trading/bankroll');
    const bankroll = await bankrollManager.getBankroll();
    const bankrollUsd = bankroll.totalUsd;
    
    // Calculate today's PnL and fees from order events
    const today = await db
      .select({
        dailyPnlUsd: sql<string>`COALESCE(SUM(${orderEvents.pnlAfterFees}), '0')`,
        feesTodayUsd: sql<string>`COALESCE(SUM(CASE WHEN ${orderEvents.feeBps} IS NOT NULL THEN (${orderEvents.price} * ${orderEvents.size} * ${orderEvents.feeBps} / 10000) ELSE 0 END), '0')`,
        totalTrades: sql<string>`COUNT(*)`,
        winningTrades: sql<string>`COUNT(CASE WHEN ${orderEvents.pnlAfterFees} > 0 THEN 1 END)`,
      })
      .from(orderEvents)
      .where(sql`date(${orderEvents.ts}) = current_date`);

    // Session metrics since bot start
    const sessionStart = new Date(botState.startTime);
    const sessionRows = await db
      .select({
        realizedPnl: sql<string>`COALESCE(SUM(${orderEvents.pnlAfterFees}), '0')`,
        tradeCount: sql<string>`COUNT(*)`
      })
      .from(orderEvents)
      .where(gte(orderEvents.ts, sessionStart));
    const sessionRealizedPnlUsd = Number(sessionRows?.[0]?.realizedPnl ?? 0);
    const runtimeHours = Math.max(0, (Date.now() - sessionStart.getTime()) / 3_600_000);

    // Get active pairs count (pairs that are actually being traded)
    const activePairsResult = await db
      .select({ count: sql<string>`COUNT(DISTINCT ${orderEvents.pairId})` })
      .from(orderEvents)
      .where(sql`date(${orderEvents.ts}) = current_date`);

    // Calculate win rate
    const totalTrades = Number(today[0]?.totalTrades ?? 0);
    const winningTrades = Number(today[0]?.winningTrades ?? 0);
    const winRate = totalTrades > 0 ? (winningTrades / totalTrades) * 100 : 0;

    // Calculate daily percentage change
    const dailyPnlUsd = Number(today[0]?.dailyPnlUsd ?? 0);
    // Gross = net + fees
    const feesTodayUsd = Number(today[0]?.feesTodayUsd ?? 0);
    const grossPnlUsd = dailyPnlUsd + feesTodayUsd;
    const dailyPnlPercent = bankrollUsd > 0 ? (dailyPnlUsd / bankrollUsd) * 100 : 0;

    // Calculate fees as percentage of PnL
    const feesPercent = dailyPnlUsd !== 0 ? (feesTodayUsd / Math.abs(dailyPnlUsd)) * 100 : 0;

    // Pull unrealized PnL from live portfolio (sum of profitAndLoss fields)
    let sessionUnrealizedPnlUsd = 0;
    try {
      const { getPortfolioBalances } = await import('../trading/adapters/definitive/trading');
      const pf = await getPortfolioBalances();
      sessionUnrealizedPnlUsd = (pf.items || [])
        .map((i: any) => Number(i?.profitAndLoss || 0))
        .reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0);
    } catch {}

    const kpis = {
      bankrollUsd: bankrollUsd,
      dailyPnlUsd: dailyPnlUsd,
      dailyPnlPercent: dailyPnlPercent,
      grossPnlUsd: grossPnlUsd,
      feesTodayUsd: feesTodayUsd,
      feesPercent: feesPercent,
      activePairs: Number(activePairsResult[0]?.count ?? 0),
      totalTrades: totalTrades,
      winningTrades: winningTrades,
      winRate: winRate,
      // Session tracking (since bot start)
      sessionStartTime: sessionStart.toISOString(),
      sessionRuntimeHours: Number(runtimeHours.toFixed(2)),
      sessionRealizedPnlUsd,
      sessionUnrealizedPnlUsd,
      sessionTotalPnlUsd: sessionRealizedPnlUsd + sessionUnrealizedPnlUsd,
      // Convenience: session totals broken out
      session: {
        realizedUsd: sessionRealizedPnlUsd,
        unrealizedUsd: sessionUnrealizedPnlUsd,
        totalUsd: sessionRealizedPnlUsd + sessionUnrealizedPnlUsd,
      },
      modeCounts: { RANGE: 0, TREND: 0, PAUSE: 0 }, // Default mode counts
      isPaperTrading: process.env.ENABLE_LIVE_TRADING !== 'true',
      lastUpdated: new Date().toISOString(),
    };
    res.json(kpis);
  });

  // Get recent trades for Live Trading Panel
  app.get('/api/trades', async (req: Request, res: Response) => {
    try {
      const limit = parseInt(req.query.limit as string) || 50;
      
      console.log(`[trades] Fetching ${limit} trades from today`);
      
      // Get recent trades from today
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      
      const trades = await db.select().from(orderEvents)
        .where(sql`date(${orderEvents.ts}) >= date(${today})`)
        .orderBy(desc(orderEvents.ts))
        .limit(limit);
      
      console.log(`[trades] Found ${trades.length} trades`);
      
      if (trades.length > 0) {
        console.log(`[trades] Sample trade:`, JSON.stringify(trades[0], null, 2));
      }
      
      // Resolve pair symbols for readability
      const pairIds = Array.from(new Set(trades.map(t => t.pairId).filter((v): v is number => v != null)));
      const pairs = pairIds.length
        ? await db
            .select({ id: tradingPairs.id, symbol: tradingPairs.symbol })
            .from(tradingPairs)
            .where(inArray(tradingPairs.id, pairIds))
        : [];
      const idToSymbol = Object.fromEntries(pairs.map(p => [p.id, p.symbol] as const));

      // Format trades for display
      const formattedTrades = trades.map(trade => ({
        id: trade.id,
        timestamp: trade.ts,
        pairId: trade.pairId != null ? (idToSymbol[trade.pairId] || `Pair ${trade.pairId}`) : 'N/A',
        type: trade.type,
        mode: trade.mode,
        side: trade.side,
        price: Number(trade.price || 0),
        size: Number(trade.size || 0),
        pnlAfterFees: Number(trade.pnlAfterFees || 0),
        feeBps: Number(trade.feeBps || 0),
        maker: trade.maker,
        reason: trade.reason,
        invBefore: Number(trade.invBefore || 0),
        invAfter: Number(trade.invAfter || 0),
        // Calculate individual trade PnL
        tradePnl: Number(trade.pnlAfterFees || 0),
        // Calculate fees for this trade
        tradeFees: Number(trade.price || 0) * Number(trade.size || 0) * Number(trade.feeBps || 0) / 10000,
      }));
      
      console.log(`[trades] Returning ${formattedTrades.length} formatted trades`);
      if (formattedTrades.length > 0) {
        console.log(`[trades] Sample formatted trade:`, JSON.stringify(formattedTrades[0], null, 2));
      }
      
      res.json(formattedTrades);
    } catch (error) {
      console.error('Error fetching trades:', error);
      res.status(500).json({ message: 'Internal server error' });
    }
  });

  // Debug endpoint to check if there are any trades at all
  app.get('/api/trades/debug', async (req: Request, res: Response) => {
    try {
      console.log('[trades-debug] Testing database connection...');
      
      // Test basic database connection
      const allTrades = await db.select().from(orderEvents).limit(5);
      console.log('[trades-debug] Found', allTrades.length, 'total trades');
      
      const todayTrades = await db.select().from(orderEvents)
        .where(sql`date(${orderEvents.ts}) = current_date`)
        .limit(5);
      console.log('[trades-debug] Found', todayTrades.length, 'trades today');
      
      res.json({
        totalTrades: allTrades.length,
        todayTrades: todayTrades.length,
        sampleAllTrades: allTrades.slice(0, 2),
        sampleTodayTrades: todayTrades.slice(0, 2),
        currentDate: new Date().toISOString(),
        databaseConnected: true,
      });
    } catch (error) {
      console.error('[trades-debug] Error:', error);
      res.status(500).json({ 
        message: 'Internal server error',
        error: error instanceof Error ? error.message : 'Unknown error',
        databaseConnected: false
      });
    }
  });

  // Get current portfolio positions with P&L
  app.get('/api/portfolio', async (req: Request, res: Response) => {
    try {
      console.log('[portfolio] Fetching current portfolio positions...');
      
      // Get current portfolio from Definitive API
      const { getPortfolioBalances } = await import('../trading/adapters/definitive/trading');
      const portfolio = await getPortfolioBalances();
      
      if (!portfolio || !Array.isArray(portfolio.items)) {
        console.warn('[portfolio] No portfolio data available');
        return res.json({ positions: [], totalValue: 0, totalPnl: 0 });
      }

      // Calculate total portfolio value and P&L
      let totalValue = 0;
      let totalPnl = 0;
      
      const positions = portfolio.items
        .filter(item => item.symbol && item.amount > 0)
        .map(item => {
          const value = item.usdValue || 0;
          const pnl = item.profitAndLoss || 0;
          const pnlPercent = item.profitAndLossPercent || 0;
          
          totalValue += value;
          totalPnl += pnl;
          
          return {
            symbol: item.symbol,
            amount: item.amount,
            usdValue: value,
            profitAndLoss: pnl,
            profitAndLossPercent: pnlPercent,
            entryPrice: item.entryPrice,
            currentPrice: value / item.amount,
            chain: item.asset?.chain?.name || 'Unknown'
          };
        })
        .sort((a, b) => Math.abs(b.profitAndLoss) - Math.abs(a.profitAndLoss)); // Sort by P&L magnitude

      console.log(`[portfolio] Found ${positions.length} positions, total value: $${totalValue.toFixed(2)}, total P&L: $${totalPnl.toFixed(2)}`);
      
      res.json({
        positions,
        totalValue,
        totalPnl,
        totalPnlPercent: totalValue > 0 ? (totalPnl / totalValue) * 100 : 0,
        lastUpdated: new Date().toISOString()
      });
      
    } catch (error) {
      console.error('[portfolio] Error fetching portfolio:', error);
      res.status(500).json({ 
        message: 'Failed to fetch portfolio',
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  });
}


