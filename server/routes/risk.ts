import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db } from "../db/drizzle";
import { riskConfigs } from "../db/schema";
import { botState } from "../core/state";

const RiskSchema = z.object({
  maxInventoryPctPerToken: z.number().min(0).max(1),
  minEdgeBps: z.number().int().nonnegative(),
  atrMinPct: z.number().nonnegative(),
  midMoveBps: z.number().int().nonnegative(),
  quoteTtlMs: z.number().int().positive(),
  nLosses: z.number().int().nonnegative(),
  cooldownMin: z.number().int().nonnegative(),
  cancelAckMs: z.number().int().positive(),
  throughBps: z.number().int().nonnegative(),
  dailyLossCapPct: z.number().min(0).max(1),
  flattenOnCap: z.boolean(),
  rugKillPct: z.number().positive(),
  rugWindowMin: z.number().int().positive(),
  minDepth2pctUsd: z.number().nonnegative(),
  minVol24hUsd: z.number().nonnegative(),
  maxPriceImpactBps: z.number().nonnegative(),
  maxSlippageBps: z.number().nonnegative(),
});

export function registerRiskRoutes(app: Express) {
  app.get("/api/risk", async (_req: Request, res: Response) => {
    res.json(botState.risk);
  });

  app.post("/api/risk", async (req: Request, res: Response) => {
    const parsed = RiskSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Invalid risk config" });
    botState.risk = parsed.data;
    await db.insert(riskConfigs).values({ json: parsed.data });
    res.json(botState.risk);
  });
}


