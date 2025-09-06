import { z } from "zod";
import dotenv from "dotenv";

dotenv.config();

export const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().default(8080),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().optional(),
  DATASOURCE: z.enum(["MOCK", "REAL"]).default("MOCK"),
  FRONTEND_ORIGIN: z.string().default("http://localhost:5173"),
  DEXSCREENER_BASE: z.string().default("https://api.dexscreener.com"),
  SOLANA_RPC: z.string().optional(),
  JUPITER_BASE: z.string().default("https://quote-api.jup.ag/v6"),
  ETH_RPC: z.string().optional(),
  AGGREGATOR_BASE: z.string().optional(),
  WALLET_SOLANA_PRIVATE_KEY: z.string().optional(),
  WALLET_EVM_PRIVATE_KEY: z.string().optional(),
  // discovery providers
  BIRDEYE_API_KEY: z.string().optional(),
  BIRDEYE_BASE: z.string().default("https://public-api.birdeye.so"),
  BIRDEYE_DISCOVERY_URL: z.string().optional(),
  // Optional override for Birdeye markets endpoint used to validate USDC pools
  BIRDEYE_MARKETS_URL: z.string().optional(),
  GECKO_TERMINAL_BASE: z.string().default("https://api.geckoterminal.com/api/v2"),
  GECKO_DISCOVERY_URL: z.string().optional(),
  // Definitive adapter configuration
  DEF_API_BASE: z.string().default("https://ddp.definitive.fi"),
  DEF_API_KEY: z.string().default(""),
  DEF_API_SECRET: z.string().default(""), // may include dpks_ prefix
  DEF_CHAIN_DEFAULT: z.string().default("solana"), // 'solana' | 'ethereum' | 'base' | ...
  DEF_ENABLE_DEGEN_MODE: z
    .string()
    .optional()
    .transform((v) => (v === "1" || v === "true" ? true : v === undefined ? undefined : false))
    .pipe(z.boolean().default(true)),
  DEF_DEFAULT_SLIPPAGE_BPS: z.coerce.number().int().nonnegative().default(100),
  DEF_MAX_PRICE_IMPACT_BPS: z.coerce.number().int().nonnegative().default(100),
  DEF_SOL_MAX_PRIORITY_FEE_LAMPORTS: z.coerce.number().int().nonnegative().default(0),
  DEF_TIMEOUT_MS: z.coerce.number().int().positive().default(8000),
  DEF_VAULT_ID: z.string().min(1).default(""),
  // Fallback configuration for API reliability
  DEF_FALLBACK_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v === "1" || v === "true" ? true : false))
    .pipe(z.boolean().default(true)),
  DEF_FALLBACK_MAX_RETRIES: z.coerce.number().int().nonnegative().default(3),
  DEF_FALLBACK_RETRY_DELAY_MS: z.coerce.number().int().positive().default(1000),
  DEF_FALLBACK_CIRCUIT_BREAKER_THRESHOLD: z.coerce.number().int().positive().default(5),
  DEF_FALLBACK_CIRCUIT_BREAKER_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  // Trading size configuration
  DEFAULT_ORDER_NOTIONAL_USD: z.coerce.number().positive().default(1.10),
  ENGINE_MIN_NOTIONAL_USD: z.coerce.number().positive().default(1.0),
  USDC_MINT_SOL: z.string().default("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"),
  // Snipe strategy knobs
  SNIPE_MIN_LIQ_USD: z.coerce.number().nonnegative().default(25000),
  SNIPE_MIN_VOL1H_USD: z.coerce.number().nonnegative().default(75000),
  SNIPE_M5_CHANGE_PCT: z.coerce.number().nonnegative().default(3),
  SNIPE_MAX_PRICE_IMPACT_BPS: z.coerce.number().int().nonnegative().default(30),
  SNIPE_MAX_SLIPPAGE_BPS: z.coerce.number().int().nonnegative().default(50),
  SNIPE_ENTRY_USD: z.coerce.number().positive().default(5),
  SNIPE_SCALE_STEPS: z.coerce.number().int().positive().default(3),
  SNIPE_TIME_STOP_MIN: z.coerce.number().int().positive().default(25),
  MAX_CONCURRENT_SNIPES: z.coerce.number().int().nonnegative().default(3),
  // Safety rails
  ENABLE_LIVE_TRADING: z
    .string()
    .optional()
    .transform((v) => (v === "1" || v === "true" ? true : false))
    .pipe(z.boolean().default(false)),
  // legacy flag (kept for backward compatibility; prefer ENABLE_LIVE_TRADING)
  ENABLE_TRADING: z
    .string()
    .optional()
    .transform((v) => (v === "1" || v === "true" ? true : false))
    .pipe(z.boolean().default(false)),
  // Position management and exits
  ENABLE_EXITS: z
    .string()
    .optional()
    .transform((v) => (v === "1" || v === "true" ? true : false))
    .pipe(z.boolean().default(false)),
});

export type Env = z.infer<typeof EnvSchema>;

export const env: Env = EnvSchema.parse(process.env);

export const DEFAULT_RISK = {
  maxInventoryPctPerToken: 0.05, // 5% max per token (reduced from 30% for safety)
  minEdgeBps: 50,
  atrMinPct: 0.002,
  midMoveBps: 15,
  quoteTtlMs: 12000,
  nLosses: 3,
  cooldownMin: 10,
  cancelAckMs: 3500,
  throughBps: 8,
  dailyLossCapPct: 0.5,
  flattenOnCap: true,
  rugKillPct: 15,
  rugWindowMin: 5,
  minDepth2pctUsd: 50000,
  minVol24hUsd: 1000000,
  maxPriceImpactBps: 80,
  maxSlippageBps: 50,
} as const;

// Typed runtime configuration used by the adapter/engine
export const cfg = {
  datasource: env.DATASOURCE,
  nodeEnv: env.NODE_ENV,
  frontendOrigin: env.FRONTEND_ORIGIN,
  definitive: {
    apiBase: env.DEF_API_BASE,
    apiKey: env.DEF_API_KEY,
    apiSecret: env.DEF_API_SECRET,
    defaultChain: env.DEF_CHAIN_DEFAULT,
    enableDegenMode: env.DEF_ENABLE_DEGEN_MODE,
    defaultSlippageBps: env.DEF_DEFAULT_SLIPPAGE_BPS,
    maxPriceImpactBps: env.DEF_MAX_PRICE_IMPACT_BPS,
    solMaxPriorityFeeLamports: env.DEF_SOL_MAX_PRIORITY_FEE_LAMPORTS,
    timeoutMs: env.DEF_TIMEOUT_MS,
    vaultId: env.DEF_VAULT_ID,
    fallback: {
      enabled: env.DEF_FALLBACK_ENABLED,
      maxRetries: env.DEF_FALLBACK_MAX_RETRIES,
      retryDelayMs: env.DEF_FALLBACK_RETRY_DELAY_MS,
      circuitBreakerThreshold: env.DEF_FALLBACK_CIRCUIT_BREAKER_THRESHOLD,
      circuitBreakerTimeoutMs: env.DEF_FALLBACK_CIRCUIT_BREAKER_TIMEOUT_MS,
    },
  },
  safety: {
    enableLiveTrading: env.ENABLE_LIVE_TRADING !== undefined ? env.ENABLE_LIVE_TRADING : (env.ENABLE_TRADING || false),
  },
  trading: {
    defaultOrderNotionalUsd: env.DEFAULT_ORDER_NOTIONAL_USD,
    engineMinNotionalUsd: env.ENGINE_MIN_NOTIONAL_USD,
    usdcMintSol: env.USDC_MINT_SOL,
    maxInventoryPctPerToken: 0.05, // 5% max per token (reduced from 30% for safety)
    snipe: {
      minLiqUsd: env.SNIPE_MIN_LIQ_USD,
      minVol1hUsd: env.SNIPE_MIN_VOL1H_USD,
      m5ChangePct: env.SNIPE_M5_CHANGE_PCT,
      maxPriceImpactBps: env.SNIPE_MAX_PRICE_IMPACT_BPS,
      maxSlippageBps: env.SNIPE_MAX_SLIPPAGE_BPS,
      entryUsd: env.SNIPE_ENTRY_USD,
      scaleSteps: env.SNIPE_SCALE_STEPS,
      timeStopMin: env.SNIPE_TIME_STOP_MIN,
      maxConcurrent: env.MAX_CONCURRENT_SNIPES,
    },
  },
  exits: {
    enabled: env.ENABLE_EXITS,
  },
} as const;


