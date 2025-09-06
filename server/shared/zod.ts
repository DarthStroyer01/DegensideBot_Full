import { z } from "zod";

export const PairQuerySchema = z.object({
  minVolume: z.string().optional(),
  maxSpread: z.string().optional(),
  chain: z.string().optional(),
});


