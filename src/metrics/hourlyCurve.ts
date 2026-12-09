/**
 * "Hour by hour": how far Solana's weekend price is from Monday's open at every hour of the
 * weekend, next to the no-change guess. For each graded weekend and stock, the token's last
 * trade at or before (open − h hours) is turned into an implied Monday gap the same way the
 * checkpoints do it (token move since Friday's close, so Friday's basis is stripped), and its
 * miss against the real opening gap is averaged per hour. When nothing traded since Friday the
 * implied gap is 0, exactly the no-change guess: no trade, no information.
 */
import type { OhlcvCandle } from "../coingecko/client.js";
import type { WeekendGapObservation } from "./engine.js";

export interface CurvePoint {
  hoursBeforeOpen: number;
  pairs: number;
  avgMissPct: number;
  noChangeMissPct: number;
  hitRate: number | null; // sign of the implied gap matches the real gap (real gap ≠ 0, implied ≠ 0)
}

/** Is the gain at one lead real or luck? Weekends are resampled whole, since stocks move together. */
export interface LeadRobustness {
  hoursBeforeOpen: number;
  weekends: number;
  /** 1 - avg miss / no-change miss (0.3 = 30% smaller miss). */
  gain: number;
  /** 95% range of the gain over 2,000 resamples of whole weekends (fixed seed, so it repeats). */
  gainLow: number;
  gainHigh: number;
  /** Weekends where the weekend price missed less than "nothing changes", summed over its stocks. */
  weekendsBetter: number;
  /** The same gain on the earlier half of the weekends and on the later half, in time order. */
  earlierHalfGain: number | null;
  laterHalfGain: number | null;
}

export interface HourlyCurve {
  generatedAt: string;
  weekends: number;
  pairs: number;
  points: CurvePoint[]; // from the longest lead to 0, step 1 hour
  robustness?: LeadRobustness[];
}

/** Leads checked for robustness: Saturday noon, Sunday noon (before futures), 04:00 ET Monday, last hour. */
export const ROBUSTNESS_LEADS = [45, 21, 5, 0];
const BOOTSTRAP_RUNS = 2000;

/** Small deterministic generator (mulberry32), so the published range is reproducible. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** perWeekend: [miss sum, no-change sum] per weekend, in time order. */
export function leadRobustness(hoursBeforeOpen: number, perWeekend: Array<[number, number]>): LeadRobustness | null {
  const n = perWeekend.length;
  if (n < 6) return null;
  const gainOf = (rows: Array<[number, number]>) => {
    const miss = rows.reduce((s, r) => s + r[0], 0);
    const zero = rows.reduce((s, r) => s + r[1], 0);
    return zero > 0 ? 1 - miss / zero : null;
  };
  const gain = gainOf(perWeekend);
  if (gain === null) return null;
  const rand = rng(20261209 + hoursBeforeOpen);
  const draws: number[] = [];
  for (let i = 0; i < BOOTSTRAP_RUNS; i++) {
    const sample: Array<[number, number]> = [];
    for (let j = 0; j < n; j++) sample.push(perWeekend[Math.floor(rand() * n)]);
    const g = gainOf(sample);
    if (g !== null) draws.push(g);
  }
  draws.sort((a, b) => a - b);
  const q = (p: number) => draws[Math.min(draws.length - 1, Math.max(0, Math.floor(p * draws.length)))];
  const half = Math.floor(n / 2);
  return {
    hoursBeforeOpen,
    weekends: n,
    gain,
    gainLow: q(0.025),
    gainHigh: q(0.975),
    weekendsBetter: perWeekend.filter((r) => r[0] < r[1]).length,
    earlierHalfGain: gainOf(perWeekend.slice(0, half)),
    laterHalfGain: gainOf(perWeekend.slice(half)),
  };
}

/** Standard weekend: Friday 16:00 ET to Monday 09:30 ET. */
export const STANDARD_WEEKEND_HOURS = 65.5;

/**
 * The last hourly candle that had finished by tSec (a candle covers [ts, ts + 3600), as in the
 * checkpoint code), so no reading ever uses a price from after its own moment.
 */
export function lastFinishedCandle(candles: OhlcvCandle[], tSec: number): OhlcvCandle | null {
  let lo = 0;
  let hi = candles.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].timestampSec + 3600 <= tSec) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found >= 0 ? candles[found] : null;
}

/**
 * observations: one checkpoint's rows (any checkpoint; each weekend × stock is used once).
 * candlesBySymbol: hourly candles, sorted by time.
 */
export function computeHourlyCurve(
  observations: WeekendGapObservation[],
  candlesBySymbol: Map<string, OhlcvCandle[]>,
  opts: { issuers?: string[]; maxHours?: number; nowMs?: number } = {}
): HourlyCurve {
  const issuers = opts.issuers ?? ["xStocks"];
  const maxHours = opts.maxHours ?? Math.floor(STANDARD_WEEKEND_HOURS);
  const seen = new Set<string>();
  const rows = observations.filter((o) => {
    if (o.dataStatus !== "complete" || o.preOpenVolumeUsd <= 0 || !issuers.includes(o.issuer)) return false;
    if (!(o.tokenFriClosePrice > 0)) return false;
    const k = `${o.windowId}|${o.symbol}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const sum = Array.from({ length: maxHours + 1 }, () => ({ n: 0, miss: 0, zero: 0, hits: 0, signed: 0 }));
  // Per lead and weekend: [miss sum, no-change sum, Monday open], for the robustness check.
  const byWeekend = new Map<number, Map<string, [number, number, number]>>(ROBUSTNESS_LEADS.map((h) => [h, new Map()]));
  const windows = new Set<string>();
  for (const o of rows) {
    const candles = candlesBySymbol.get(o.symbol);
    if (!candles || candles.length === 0) continue;
    windows.add(o.windowId);
    for (let h = 0; h <= maxHours; h++) {
      const tMs = o.openUtcMs - h * 3_600_000;
      if (tMs < o.closeUtcMs) continue; // before Friday's close: not part of this weekend
      // Only weekend trading counts: a candle that started before Friday's close is the
      // reference itself, so with no weekend trade yet the implied gap is 0.
      const c = lastFinishedCandle(candles, Math.floor(tMs / 1000));
      const weekendTrade = c != null && c.timestampSec * 1000 >= o.closeUtcMs && c.close > 0;
      const implied = weekendTrade ? c.close / o.tokenFriClosePrice - 1 : 0;
      const s = sum[h];
      s.n += 1;
      s.miss += Math.abs(implied - o.actualGapPct);
      s.zero += Math.abs(o.actualGapPct);
      const wk = byWeekend.get(h);
      if (wk) {
        const cur = wk.get(o.windowId) ?? [0, 0, o.openUtcMs];
        cur[0] += Math.abs(implied - o.actualGapPct);
        cur[1] += Math.abs(o.actualGapPct);
        wk.set(o.windowId, cur);
      }
      if (o.actualGapPct !== 0 && implied !== 0) {
        s.signed += 1;
        if (Math.sign(implied) === Math.sign(o.actualGapPct)) s.hits += 1;
      }
    }
  }
  const points: CurvePoint[] = [];
  for (let h = maxHours; h >= 0; h--) {
    const s = sum[h];
    if (s.n === 0) continue;
    points.push({
      hoursBeforeOpen: h,
      pairs: s.n,
      avgMissPct: s.miss / s.n,
      noChangeMissPct: s.zero / s.n,
      hitRate: s.signed ? s.hits / s.signed : null,
    });
  }
  const robustness = ROBUSTNESS_LEADS.flatMap((h) => {
    const rowsForLead = [...(byWeekend.get(h)?.values() ?? [])].sort((a, b) => a[2] - b[2]).map((r) => [r[0], r[1]] as [number, number]);
    const r = leadRobustness(h, rowsForLead);
    return r ? [r] : [];
  });
  return {
    generatedAt: new Date(opts.nowMs ?? Date.now()).toISOString(),
    weekends: windows.size,
    pairs: rows.filter((o) => candlesBySymbol.get(o.symbol)?.length).length,
    points,
    robustness,
  };
}

/** Share of the no-change miss that Solana's price removes at a given lead (0.3 = 30% smaller miss). */
export function improvementAt(curve: HourlyCurve, hoursBeforeOpen: number): number | null {
  const p = curve.points.find((x) => x.hoursBeforeOpen === hoursBeforeOpen);
  if (!p || p.noChangeMissPct <= 0) return null;
  return 1 - p.avgMissPct / p.noChangeMissPct;
}
