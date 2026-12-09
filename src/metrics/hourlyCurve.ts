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

export interface HourlyCurve {
  generatedAt: string;
  weekends: number;
  pairs: number;
  points: CurvePoint[]; // from the longest lead to 0, step 1 hour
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
  return {
    generatedAt: new Date(opts.nowMs ?? Date.now()).toISOString(),
    weekends: windows.size,
    pairs: rows.filter((o) => candlesBySymbol.get(o.symbol)?.length).length,
    points,
  };
}

/** Share of the no-change miss that Solana's price removes at a given lead (0.3 = 30% smaller miss). */
export function improvementAt(curve: HourlyCurve, hoursBeforeOpen: number): number | null {
  const p = curve.points.find((x) => x.hoursBeforeOpen === hoursBeforeOpen);
  if (!p || p.noChangeMissPct <= 0) return null;
  return 1 - p.avgMissPct / p.noChangeMissPct;
}
