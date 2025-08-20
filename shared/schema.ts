import { sql } from "drizzle-orm";
import { pgTable, text, varchar, integer, real, boolean, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
});

// Trading Bot Types
export type Mode = 'RANGE' | 'TREND' | 'PAUSE';
export type EventType = 'ORDER_PLACED'|'ORDER_CANCELED'|'FILL'|'MODE_SWITCH'|'RISK_TRIP'|'API_WARN'|'PAUSE'|'RESUME';
export type Chain = 'SOL'|'ETH'|'BSC'|'BASE'|'ARBITRUM'|'POLY';

export const insertUserSchema = createInsertSchema(users).pick({
  username: true,
  password: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;
