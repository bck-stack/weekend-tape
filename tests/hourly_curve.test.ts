import { describe, expect, it } from "vitest";
import type { OhlcvCandle } from "../src/coingecko/client.js";
import type { WeekendGapObservation } from "../src/metrics/engine.js";
import { computeHourlyCurve, improvementAt, lastFinishedCandle } from "../src/metrics/hourlyCurve.js";

const H = 3600;
const close = Date.parse("2026-12-04T21:00:00Z"); // Fri 16:00 ET
const open = Date.parse("2026-12-07T14:30:00Z"); // Mon 09:30 ET

function obs(symbol: string, actualGapPct: number): WeekendGapObservation {
  return {
    checkpoint: "mon_pre_open", symbol, issuer: "xStocks", windowId: "w1", dataStatus: "complete", preOpenVolumeUsd: 100,
    tokenFriClosePrice: 100, actualGapPct, openUtcMs: open, closeUtcMs: close,
  } as unknown as WeekendGapObservation;
}

describe("hour-by-hour curve", () => {
  it("never reads a candle that had not finished by the reading time", () => {
    const candles: OhlcvCandle[] = [{ timestampSec: 1000 * H, open: 1, high: 1, low: 1, close: 5, volumeUsd: 1 }];
    expect(lastFinishedCandle(candles, 1000 * H + 3599)).toBeNull();
    expect(lastFinishedCandle(candles, 1001 * H)?.close).toBe(5);
  });

  it("is the no-change guess until the token trades, then follows the weekend price", () => {
    // Token flat until Monday 07:00 UTC, then a +4% trade in the candle 07:00–08:00; the stock opens +5%.
    const tradeStart = Date.parse("2026-12-07T07:00:00Z") / 1000;
    const candles = new Map([["AAPLx", [
      { timestampSec: close / 1000 - H, open: 100, high: 100, low: 100, close: 100, volumeUsd: 1 },
      { timestampSec: tradeStart, open: 100, high: 104, low: 100, close: 104, volumeUsd: 1 },
    ]]]);
    const curve = computeHourlyCurve([obs("AAPLx", 0.05), obs("AAPLx", 0.05)], candles);
    expect(curve.pairs).toBe(1); // the duplicate weekend × stock is used once
    const at = (h: number) => curve.points.find((p) => p.hoursBeforeOpen === h)!;
    // 8 hours before the open (06:30 UTC) nothing had traded: miss = no-change miss.
    expect(at(8).avgMissPct).toBeCloseTo(0.05, 10);
    expect(improvementAt(curve, 8)).toBeCloseTo(0, 10);
    // 6 hours before (08:30 UTC) the 07:00 candle has finished: miss 1 point, 80% smaller.
    expect(at(6).avgMissPct).toBeCloseTo(0.01, 10);
    expect(improvementAt(curve, 6)).toBeCloseTo(0.8, 10);
    expect(at(6).hitRate).toBe(1);
  });
});

import { renderHourByHourSection } from "../src/web/dashboard.js";

describe("hour-by-hour section", () => {
  it("states the finding from the curve's own numbers and draws both lines", () => {
    const points = Array.from({ length: 66 }, (_, i) => {
      const lead = 65 - i;
      const miss = lead >= 16 ? 0.016 : 0.016 * (0.4 + (0.6 * lead) / 16);
      return { hoursBeforeOpen: lead, pairs: 10, avgMissPct: miss, noChangeMissPct: 0.016, hitRate: 0.6 };
    });
    const html = renderHourByHourSection({ generatedAt: "2026-12-09T00:00:00Z", weekends: 3, pairs: 10, points });
    expect(html).toContain("What Solana knows, hour by hour");
    expect(html).toContain("within 0% either way");
    expect(html).toContain("by 04:00 ET Monday it misses 41% less");
    expect(html).toContain("in the last hour before the open 60% less");
    expect(html).toContain("CME futures reopen (Sun 18:00 ET)");
    expect(html).toContain("Before futures: within ±0% of &quot;no change&quot;");
    expect(html).toContain("By 04:00 ET: 41% smaller miss");
    expect(html.match(/<polyline/g)).toHaveLength(2);
    expect(renderHourByHourSection(null)).toBe("");
  });
});

describe("is it luck", () => {
  it("gives a weekend-resampled range that is repeatable and catches a gain that is not there", async () => {
    const { leadRobustness } = await import("../src/metrics/hourlyCurve");
    // 20 weekends where the weekend price halves the miss: the whole range stays above zero.
    const real = Array.from({ length: 20 }, (_, i) => [0.5 + (i % 3) * 0.1, 1 + (i % 4) * 0.2] as [number, number]);
    const a = leadRobustness(5, real)!;
    expect(a.gain).toBeGreaterThan(0.3);
    expect(a.gainLow).toBeGreaterThan(0);
    expect(a.weekendsBetter).toBe(20);
    expect(leadRobustness(5, real)).toEqual(a); // fixed seed
    // Half the weekends better, half worse by the same amount: the range spans zero.
    const coin = Array.from({ length: 20 }, (_, i) => (i % 2 ? [0.5, 1] : [1.5, 1]) as [number, number]);
    const b = leadRobustness(21, coin)!;
    expect(b.gainLow).toBeLessThan(0);
    expect(b.gainHigh).toBeGreaterThan(0);
    expect(leadRobustness(5, real.slice(0, 4))).toBeNull();
  });
});
