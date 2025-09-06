import express, { type Request, Response, NextFunction } from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import pino from "pino";
import pinoHttp from "pino-http";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { env } from "./core/config";
import { startSchedulers, stopSchedulers } from "./core/scheduler";
import { initializePortfolioIds } from "./trading/adapters/definitive/trading";

const app = express();
const logger = pino({ level: process.env.LOG_LEVEL || "info" });
app.use(pinoHttp({ logger }));
// In development, relax CSP so Vite HMR and inline scripts work
if (env.NODE_ENV === 'development') {
  app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
} else {
  app.use(helmet());
}
// Allow local origins during dev; in prod use FRONTEND_ORIGIN
app.use(cors({ origin: env.NODE_ENV === 'development' ? true : env.FRONTEND_ORIGIN, credentials: true }));
// Rate limiting: enable only in production, and only for API routes
if (process.env.NODE_ENV === 'production') {
  app.use('/api', rateLimit({ windowMs: 60_000, max: 600 }));
}
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  const server = await registerRoutes(app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    res.status(status).json({ message });
    throw err;
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(String(env.PORT || process.env.PORT || '5000'), 10);
  server.listen({
    port,
    host: "0.0.0.0",
  }, async () => {
    log(`serving on port ${port}`);
    
    // CRITICAL SAFETY: Verify trading mode before starting
    const { cfg } = await import('./core/config');
    if (cfg.safety.enableLiveTrading) {
      log('⚠️  WARNING: LIVE TRADING IS ENABLED - Real money will be traded!');
      log(`   To disable live trading, set ENABLE_LIVE_TRADING=false in environment`);
    } else {
      log('✅ PAPER TRADING MODE - No real money will be traded');
    }
    
    // Initialize portfolio IDs to avoid extra I/O during trades
    try {
      await initializePortfolioIds();
      log('Portfolio IDs initialized successfully');
    } catch (error) {
      log(`Failed to initialize portfolio IDs: ${error}`);
    }
    
    // Position reconciliation - critical for bot restarts
    try {
      const { reconcilePositions } = await import('./trading/position');
      const { riskManager } = await import('./trading/risk');
      
      // First, sync risk manager with actual portfolio
      log('🔄 Syncing risk manager with current portfolio...');
      await riskManager.syncWithPortfolio();
      
      // Then reconcile position book
      const reconciliation = await reconcilePositions();
      
      if (reconciliation.synced > 0) {
        log(`✅ Position reconciliation: ${reconciliation.synced} positions synced`);
      }
      if (reconciliation.discrepancies.length > 0) {
        log(`⚠️  Position discrepancies: ${reconciliation.discrepancies.length} found`);
        reconciliation.discrepancies.forEach(d => log(`   - ${d}`));
      }
      if (reconciliation.errors.length > 0) {
        log(`❌ Position reconciliation errors: ${reconciliation.errors.length}`);
        reconciliation.errors.forEach(e => log(`   - ${e}`));
      }
    } catch (error) {
      log(`Failed to reconcile positions: ${error}`);
    }
    
    startSchedulers();
  });
  
  process.on('SIGINT', () => shutdown(server));
  process.on('SIGTERM', () => shutdown(server));
})();

function shutdown(server: any) {
  log('shutting down...');
  stopSchedulers();
  server.close?.(() => process.exit(0));
}
