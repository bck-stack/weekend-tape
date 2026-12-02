import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseOhlcvList } from "../src/coingecko/client.js";
import { buildWeekendWindows } from "../src/market/calendar.js";
import { parseYahooChartResponse } from "../src/market/yahoo.js";
import {
  CHECKPOINT_IDS,
  evaluateWeekendWindows,
  summarizeAllCheckpoints,
  summarizeTokenAccuracy,
  wilsonInterval,
} from "../src/metrics/engine.js";
import { estimatePoolTradeImpact } from "../src/metrics/liquidity.js";
import { PRIMARY_TOKENS } from "../src/universe/tokens.js";

function loadRealTslaData() {
  const ohlcvRaw = JSON.parse(
    readFileSync(resolve(process.cwd(), "fixtures", "tslax_ohlcv_1000h.json"), "utf8")
  ) as { body: { data: { attributes: { ohlcv_list: number[][] } } } };
  const stockRaw = JSON.parse(
    readFileSync(resolve(process.cwd(), "fixtures", "stock_tsla_yahoo.json"), "utf8")
  ) as { body: Parameters<typeof parseYahooChartResponse>[1] };

  return {
    candles: parseOhlcvList(ohlcvRaw.body.data.attributes.ohlcv_list),
    stockBars: parseYahooChartResponse("TSLA", stockRaw.body),
  };
}

describe("weekend gap metrics engine", () => {
  it("matches all three hand-verified real TSLAx weekends in docs/CHECKS.md", () => {
    const { candles, stockBars } = loadRealTslaData();
    const windows = buildWeekendWindows("2026-10-20", "2026-12-01");
    const obs = evaluateWeekendWindows(windows, stockBars, candles, {
      symbol: "TSLAx",
      underlying: "TSLA",
      issuer: "xStocks",
      poolLiquidityUsd: 2209510,
    });

    const nov6 = obs.find((o) => o.windowId === "2026-11-06_to_2026-11-09")!;
    expect(nov6.dataStatus).toBe("complete");
    expect(nov6.preOpenVwapHours).toBe(4);
    expect(nov6.preOpenVwap).toBeCloseTo(360.8167, 2);
    expect(nov6.impliedGapPct * 100).toBeCloseTo(0.8545, 2);
    expect(nov6.actualGapPct * 100).toBeCloseTo(0.5667, 2);
    expect(nov6.directionHit).toBe(true);
    expect(nov6.beatsZeroBaseline).toBe(true);

    const nov13 = obs.find((o) => o.windowId === "2026-11-13_to_2026-11-16")!;
    expect(nov13.preOpenVwap).toBeCloseTo(386.8439, 2);
    expect(nov13.impliedGapPct * 100).toBeCloseTo(-0.6174, 2);
    expect(nov13.actualGapPct * 100).toBeCloseTo(-0.8252, 2);
    expect(nov13.directionHit).toBe(true);
    expect(nov13.beatsZeroBaseline).toBe(true);

    const nov27 = obs.find((o) => o.windowId === "2026-11-27_to_2026-11-30")!;
    expect(nov27.isEarlyClose).toBe(true);
    expect(nov27.durationHours).toBe(68.5);
    expect(nov27.preOpenVwap).toBeCloseTo(413.6805, 2);
    expect(nov27.impliedGapPct * 100).toBeCloseTo(3.829, 2);
    expect(nov27.actualGapPct * 100).toBeCloseTo(3.755, 2);
    expect(nov27.directionHit).toBe(true);
    expect(nov27.beatsZeroBaseline).toBe(true);

    const summary = summarizeTokenAccuracy(obs, {
      symbol: "TSLAx",
      underlying: "TSLA",
      issuer: "xStocks",
      latestLiquidityUsd: 2209510,
    });
    expect(summary.sampleCount).toBeGreaterThanOrEqual(4);
    expect(summary.hasMinimumSample).toBe(true);
    expect(summary.pearsonR).not.toBeNull();
  });

  it("enforces zero lookahead leakage by excluding Monday 09:00-10:00 ET candles", () => {
    const { candles, stockBars } = loadRealTslaData();
    const windows = buildWeekendWindows("2026-11-25", "2026-12-01");

    const baseline = evaluateWeekendWindows(windows, stockBars, candles, {
      symbol: "TSLAx",
      underlying: "TSLA",
      issuer: "xStocks",
      poolLiquidityUsd: 2209510,
    })[0];

    // Corrupt the Monday 14:00Z (= 09:00-10:00 ET, overlapping 09:30 ET open) candle wildly
    const corrupted = candles.map((c) =>
      c.timestampSec === 1796047200 ? { ...c, close: 9999, volumeUsd: 9_999_999 } : c
    );
    const afterCorrupt = evaluateWeekendWindows(windows, stockBars, corrupted, {
      symbol: "TSLAx",
      underlying: "TSLA",
      issuer: "xStocks",
      poolLiquidityUsd: 2209510,
    })[0];

    expect(afterCorrupt.preOpenVwap).toBe(baseline.preOpenVwap);
    expect(afterCorrupt.impliedGapPct).toBe(baseline.impliedGapPct);
  });

  it("subtracts baseline Friday premium so flat weekend at persistent premium implies ~0% gap", () => {
    const windows = buildWeekendWindows("2026-11-05", "2026-11-10");
    // Constant +2% premium from Fri close through Monday open -> 0% implied gap
    const stockBars = [
      { symbol: "ACME", dateEt: "2026-11-06", timestampSec: 1, open: 100, high: 100, low: 100, close: 100, volume: 1000 },
      { symbol: "ACME", dateEt: "2026-11-09", timestampSec: 2, open: 100, high: 100, low: 100, close: 100, volume: 1000 },
    ];
    const closeSec = Math.floor(windows[0].closeUtcMs / 1000);
    const openSec = Math.floor(windows[0].openUtcMs / 1000);
    const candles = [
      { timestampSec: closeSec - 3600, open: 102, high: 102, low: 102, close: 102, volumeUsd: 50000 },
      { timestampSec: openSec - 5400, open: 102, high: 102, low: 102, close: 102, volumeUsd: 50000 },
    ];

    const [ob] = evaluateWeekendWindows(windows, stockBars, candles, {
      symbol: "ACMEx",
      underlying: "ACME",
      issuer: "xStocks",
      poolLiquidityUsd: 500_000,
    });
    expect(ob.fridayPremiumPct).toBeCloseTo(0.02, 5);
    expect(ob.rawTokenGapPct).toBeCloseTo(0.02, 5);
    expect(ob.impliedGapPct).toBeCloseTo(0, 6);
  });

  it("flags tokens with fewer than 4 completed weekends as below minimum sample size and flags low liquidity", () => {
    const { candles, stockBars } = loadRealTslaData();
    const windows = buildWeekendWindows("2026-11-12", "2026-11-17");
    const obs = evaluateWeekendWindows(windows, stockBars, candles, {
      symbol: "TINYx",
      underlying: "TSLA",
      issuer: "Ondo",
      poolLiquidityUsd: 45_000,
    });
    expect(obs[0].lowLiquidityWarning).toBe(true);

    const summary = summarizeTokenAccuracy(obs, {
      symbol: "TINYx",
      underlying: "TSLA",
      issuer: "Ondo",
      latestLiquidityUsd: 45_000,
    });
    expect(summary.sampleCount).toBe(1);
    expect(summary.hasMinimumSample).toBe(false);
    expect(summary.lowLiquidityRate).toBe(1);
  });

  it("matches all four checkpoints for TSLAx Nov 27 weekend and computes Wilson CI + clustered distinct weekends", () => {
    const { candles, stockBars } = loadRealTslaData();
    const windows = buildWeekendWindows("2026-10-20", "2026-12-01");
    const allObs = CHECKPOINT_IDS.flatMap((cp) =>
      evaluateWeekendWindows(windows, stockBars, candles, {
        symbol: "TSLAx",
        underlying: "TSLA",
        issuer: "xStocks",
        poolLiquidityUsd: 2209510,
        checkpoint: cp,
      })
    );

    const findNov27 = (cp: (typeof CHECKPOINT_IDS)[number]) =>
      allObs.find((o) => o.checkpoint === cp && o.windowId === "2026-11-27_to_2026-11-30")!;

    expect(findNov27("fri_after_hours").impliedGapPct * 100).toBeCloseTo(-0.0141, 2);
    expect(findNov27("sun_pre_futures").impliedGapPct * 100).toBeCloseTo(1.0996, 2);
    expect(findNov27("mon_pre_market").impliedGapPct * 100).toBeCloseTo(2.6309, 2);
    expect(findNov27("mon_pre_open").impliedGapPct * 100).toBeCloseTo(3.829, 2);

    // Duplicate across a second symbol sharing the exact same weekend IDs to verify clustering
    const twoStocksSameWeekends = [
      ...allObs,
      ...allObs.map((o) => ({ ...o, symbol: "NVDAx", underlying: "NVDA" })),
    ];
    const cpSummaries = summarizeAllCheckpoints(twoStocksSameWeekends);
    const sunSummary = cpSummaries.find((c) => c.checkpoint === "sun_pre_futures")!;
    expect(sunSummary.pairCount).toBe(sunSummary.distinctWeekends * 2);
    expect(sunSummary.wilson95).not.toBeNull();
    expect(sunSummary.wilson95!.low).toBeGreaterThan(0);
    expect(sunSummary.wilson95!.high).toBeLessThanOrEqual(1);

    // Reference check for Wilson 95% on 116/152
    const w116 = wilsonInterval(116, 152);
    expect(w116.low).toBeCloseTo(0.689, 2);
    expect(w116.high).toBeCloseTo(0.824, 2);
  });

  it("computes $1,000 and $10,000 buy/sell weekend liquidity impacts for all 9 primary pools", () => {
    for (const spec of PRIMARY_TOKENS) {
      const profile = estimatePoolTradeImpact(
        spec.symbol,
        spec.poolAddress,
        spec.dexId,
        spec.observedLiquidityUsd,
        50_000
      );
      expect(profile.impacts.length).toBe(2);
      expect(profile.impacts[0].orderSizeUsd).toBe(1000);
      expect(profile.impacts[1].orderSizeUsd).toBe(10000);
      expect(profile.impacts[0].buyImpactPct!).toBeGreaterThan(0);
      expect(profile.impacts[1].sellImpactPct!).toBeGreaterThan(profile.impacts[0].sellImpactPct!);
      expect(profile.warningText).toContain("Thin weekend pools move more on small orders");
    }
  });
});
