import type { BotKpis, PairMetrics } from "../shared/types";

export function aggregateKpis(pairs: Iterable<PairMetrics>): Pick<BotKpis, 'activePairs' | 'modeCounts'> {
  const modeCounts: Record<'RANGE'|'TREND'|'PAUSE', number> = { RANGE: 0, TREND: 0, PAUSE: 0 };
  let active = 0;
  for (const p of Array.from(pairs)) {
    active += 1;
    if (p.mode === 'RANGE') modeCounts.RANGE += 1;
    else if (p.mode === 'TREND') modeCounts.TREND += 1;
    else modeCounts.PAUSE += 1;
  }
  return { activePairs: active, modeCounts };
}


