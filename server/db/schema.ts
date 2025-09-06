import { pgTable, serial, varchar, text, numeric, integer, real, boolean, timestamp, jsonb, uniqueIndex } from "drizzle-orm/pg-core";

export const tradingPairs = pgTable(
  "trading_pairs",
  {
    id: serial("id").primaryKey(),
    symbol: text("symbol").notNull(),
    chain: varchar("chain", { length: 16 }).notNull(),
    address: text("address"),
    baseAddress: text("base_address"),
    quoteAddress: text("quote_address"),
    // Display-only symbols for UI
    symbolBase: text("symbol_base"),
    symbolQuote: text("symbol_quote"),
    liquidityUsd: numeric("liquidity_usd", { precision: 20, scale: 4 }).default("0"),
    depth2pctUsd: numeric("depth2pct_usd", { precision: 20, scale: 4 }).default("0"),
    spreadBps: integer("spread_bps").default(0),
    atrPct: real("atr_pct").default(0),
    vol24hUsd: numeric("vol24h_usd", { precision: 20, scale: 4 }).default("0"),
    tokenAgeDays: integer("token_age_days").default(0),
    lastSeenTs: timestamp("last_seen_ts", { withTimezone: true }).defaultNow(),
    status: varchar("status", { length: 32 }).default("OK"),
  },
  (t) => ({
    // Primary unique constraint for upserts: (chain, baseAddress, quoteAddress) - mint-based resolution
    tradingPairsMintUq: uniqueIndex("trading_pairs_mint_unique").on(t.chain, t.baseAddress, t.quoteAddress),
    // Keep symbol-based index for backward compatibility (will be deprecated)
    tradingPairsSymbolChainUq: uniqueIndex("trading_pairs_symbol_chain_unique").on(t.symbol, t.chain),
  })
);

export const orderEvents = pgTable("order_events", {
  id: serial("id").primaryKey(),
  ts: timestamp("ts", { withTimezone: true }).defaultNow(),
  type: varchar("type", { length: 32 }).notNull(),
  pairId: integer("pair_id").references(() => tradingPairs.id),
  mode: varchar("mode", { length: 16 }).notNull(),
  side: varchar("side", { length: 8 }),
  price: numeric("price", { precision: 30, scale: 12 }),
  size: numeric("size", { precision: 30, scale: 12 }),
  mid: numeric("mid", { precision: 30, scale: 12 }),
  spreadBps: integer("spread_bps"),
  projectedNetEdgeBps: integer("projected_net_edge_bps"),
  feeBps: integer("fee_bps"),
  maker: boolean("maker"),
  reason: text("reason"),
  invBefore: numeric("inv_before", { precision: 30, scale: 12 }),
  invAfter: numeric("inv_after", { precision: 30, scale: 12 }),
  pnlAfterFees: numeric("pnl_after_fees", { precision: 30, scale: 12 }),
});

export const riskConfigs = pgTable("risk_configs", {
  id: serial("id").primaryKey(),
  updatedTs: timestamp("updated_ts", { withTimezone: true }).defaultNow(),
  json: jsonb("json").notNull(),
});

export const botStates = pgTable("bot_states", {
  id: serial("id").primaryKey(),
  bankrollUsd: numeric("bankroll_usd", { precision: 20, scale: 4 }).default("0"),
  equityUsd: numeric("equity_usd", { precision: 20, scale: 4 }).default("0"),
  dailyPnlUsd: numeric("daily_pnl_usd", { precision: 20, scale: 4 }).default("0"),
  feesTodayUsd: numeric("fees_today_usd", { precision: 20, scale: 4 }).default("0"),
  modeCountsJson: jsonb("mode_counts_json").$type<Record<string, number>>().default({}),
  updatedTs: timestamp("updated_ts", { withTimezone: true }).defaultNow(),
});

// Positions table to track entry data and PnL
export const positions = pgTable("positions", {
  id: serial("id").primaryKey(),
  pairId: integer("pair_id").references(() => tradingPairs.id).notNull(),
  symbol: text("symbol").notNull(), // Display symbol (e.g., "SOL", "INF")
  baseMint: text("base_mint").notNull(), // Base token mint address
  quoteMint: text("quote_mint").notNull(), // Quote token mint address (usually USDC)
  qty: numeric("qty", { precision: 30, scale: 12 }).default("0"), // Current position quantity
  avgCostUsd: numeric("avg_cost_usd", { precision: 30, scale: 12 }).default("0"), // Average cost basis
  entryPrice: numeric("entry_price", { precision: 30, scale: 12 }), // Entry price for PnL calculation
  openedAt: timestamp("opened_at", { withTimezone: true }), // When position was first opened
  lastFillAt: timestamp("last_fill_at", { withTimezone: true }).defaultNow(), // Last trade timestamp
  lastUpdateAt: timestamp("last_update_at", { withTimezone: true }).defaultNow(),
  status: varchar("status", { length: 16 }).default("ACTIVE"), // ACTIVE, CLOSED, etc.
}, (t) => ({
  // Unique constraint on pair and base mint
  positionsPairMintUq: uniqueIndex("positions_pair_mint_unique").on(t.pairId, t.baseMint),
}));

// Position snapshots for PnL tracking
export const positionSnapshots = pgTable("position_snapshots", {
  id: serial("id").primaryKey(),
  positionId: integer("position_id").references(() => positions.id).notNull(),
  ts: timestamp("ts", { withTimezone: true }).defaultNow(),
  qty: numeric("qty", { precision: 30, scale: 12 }).notNull(),
  priceUsd: numeric("price_usd", { precision: 30, scale: 12 }).notNull(),
  valueUsd: numeric("value_usd", { precision: 30, scale: 12 }).notNull(),
  pnlUsd: numeric("pnl_usd", { precision: 30, scale: 12 }).default("0"),
  pnlPct: numeric("pnl_pct", { precision: 10, scale: 4 }).default("0"),
});


