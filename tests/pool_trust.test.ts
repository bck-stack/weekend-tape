import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseTokenPoolsResponse, selectDeepestStablecoinPool } from "../src/coingecko/client.js";
import { handleRequest } from "../src/index.js";
import { buildWeekendWindows } from "../src/market/calendar.js";
import {
  assessPoolPriceTrust,
  evaluateWeekendWindows,
  isBasisPlausible,
  summarizeTokenAccuracy,
} from "../src/metrics/engine.js";
import { buildMondayNoteMetrics } from "../src/notes/mondayNote.js";
import { MemoryTapeStore } from "../src/storage/tapeStore.js";
import { buildLiveTapeSnapshot } from "../src/sync/backfill.js";

function loadFixtureBody(name: string): unknown {
  return (JSON.parse(readFileSync(resolve(process.cwd(), "fixtures", name), "utf8")) as { body: unknown }).body;
}

describe("Pool selection, reserve threshold, and ±20% basis guard", () => {
  it("picks deepest USDC/USDT pool from recorded TSLAon CoinGecko pools fixture (ignoring TSLAon/TSLAx & null-reserve manifest)", () => {
    const raw = loadFixtureBody("tslaon_token_pools.json") as Parameters<typeof parseTokenPoolsResponse>[0];
    const pools = parseTokenPoolsResponse(raw, "2026-12-03T06:52:00Z");
    expect(pools.length).toBe(4);

    const picked = selectDeepestStablecoinPool(pools, "KeGv7bsfR4MheC1CkmnAVceoApjrkvBhHYjWb67ondo");
    expect(picked).not.toBeNull();
    expect(picked!.address).toBe("7ffddRXsLfAzZ1UsLEm49yEmmvUu26FtbPBv6AWy9YZ2");
    expect(picked!.name).toBe("TSLAon / USDC");
    expect(picked!.reserveInUsd).toBeCloseTo(764.8534, 2);
  });

  it("picks active USDT stablecoin pool from recorded NVDAon CoinGecko pools fixture (ignoring NVDAon/NVDAx, SOL, and $0-vol $174.61 USDC)", () => {
    const raw = loadFixtureBody("nvdaon_token_pools.json") as Parameters<typeof parseTokenPoolsResponse>[0];
    const pools = parseTokenPoolsResponse(raw, "2026-12-03T06:52:00Z");
    expect(pools.length).toBe(5);

    const picked = selectDeepestStablecoinPool(pools, "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo");
    expect(picked).not.toBeNull();
    expect(picked!.address).toBe("Hrxr1QebBryjbHkfpE2t8sBNRNe2hFcRfToaNmkLtEgT");
    expect(picked!.name).toBe("NVDAon / USDT");
    expect(picked!.priceUsd).toBeCloseTo(149.93, 2);
  });

  it("rejects basis beyond ±20% and untrustworthy reserve depths across evaluateWeekendWindows, /live, /, /stocks, /overnight, and Monday notes", async () => {
    expect(isBasisPlausible(0.05)).toBe(true);
    expect(isBasisPlausible(-0.20)).toBe(true);
    expect(isBasisPlausible(-0.679)).toBe(false);
    expect(isBasisPlausible(0.25)).toBe(false);
    expect(assessPoolPriceTrust({ priceUsd: 136.9, liquidityUsd: 765, spotBasisPct: -0.679 }).ok).toBe(false);
    expect(assessPoolPriceTrust({ priceUsd: 425, liquidityUsd: 2_200_000, spotBasisPct: -0.003 }).ok).toBe(true);

    const stockBars = [
      { symbol: "TSLA", timestampSec: Math.floor(Date.parse("2026-11-27T21:00:00Z") / 1000), dateEt: "2026-11-27", open: 420, high: 428, low: 418, close: 426.46, volume: 1_000_000 },
      { symbol: "TSLA", timestampSec: Math.floor(Date.parse("2026-11-30T14:30:00Z") / 1000), dateEt: "2026-11-30", open: 430, high: 432, low: 425, close: 429, volume: 1_000_000 },
    ];
    const windows = buildWeekendWindows("2026-11-26", "2026-12-01");
    const badCandles = [
      { timestampSec: Math.floor(Date.parse("2026-11-27T17:00:00Z") / 1000), open: 136.9, high: 137, low: 136, close: 136.9, volumeUsd: 100 },
      { timestampSec: Math.floor(Date.parse("2026-11-30T08:00:00Z") / 1000), open: 137.0, high: 137.5, low: 136.5, close: 137.0, volumeUsd: 100 },
    ];
    const obs = evaluateWeekendWindows(windows, stockBars, badCandles, {
      symbol: "TSLAon",
      underlying: "TSLA",
      issuer: "Ondo",
      poolLiquidityUsd: 765,
      checkpoint: "mon_pre_market",
    });
    expect(obs[0].dataStatus).toBe("implausible_basis");
    const summary = summarizeTokenAccuracy(obs, {
      symbol: "TSLAon",
      underlying: "TSLA",
      issuer: "Ondo",
      latestLiquidityUsd: 765,
    });
    expect(summary.sampleCount).toBe(0);

    // Seed store with broken Ondo prices alongside a valid TSLAx row
    const store = new MemoryTapeStore();
    await store.upsertEquityBars("TSLA", stockBars);
    await store.upsertEquityBars("NVDA", [
      { symbol: "NVDA", timestampSec: Math.floor(Date.parse("2026-11-27T21:00:00Z") / 1000), dateEt: "2026-11-27", open: 152, high: 154, low: 151, close: 153.08, volume: 1_000_000 },
      { symbol: "NVDA", timestampSec: Math.floor(Date.parse("2026-11-30T14:30:00Z") / 1000), dateEt: "2026-11-30", open: 155, high: 156, low: 154, close: 155.5, volume: 1_000_000 },
    ]);
    await store.upsertToken({
      symbol: "TSLAon",
      underlying: "TSLA",
      issuer: "Ondo",
      tier: "issuer_comparison",
      mint: "KeGv7bsfR4MheC1CkmnAVceoApjrkvBhHYjWb67ondo",
      poolAddress: "7ffddRXsLfAzZ1UsLEm49yEmmvUu26FtbPBv6AWy9YZ2",
      dexId: "meteora",
      liquidityUsd: 765,
      lastPriceUsd: 136.9,
      volume24hUsd: 0,
      updatedAt: "2026-12-03T06:00:00Z",
    });
    await store.upsertToken({
      symbol: "NVDAon",
      underlying: "NVDA",
      issuer: "Ondo",
      tier: "issuer_comparison",
      mint: "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo",
      poolAddress: "Hrxr1QebBryjbHkfpE2t8sBNRNe2hFcRfToaNmkLtEgT",
      dexId: "manifest",
      liquidityUsd: null,
      lastPriceUsd: 174.61,
      volume24hUsd: 0,
      updatedAt: "2026-12-03T06:00:00Z",
    });
    await store.upsertToken({
      symbol: "TSLAx",
      underlying: "TSLA",
      issuer: "xStocks",
      tier: "primary",
      mint: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB",
      poolAddress: "8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF",
      dexId: "raydium-clmm",
      liquidityUsd: 2_200_000,
      lastPriceUsd: 425.1,
      volume24hUsd: 500_000,
      updatedAt: "2026-12-03T06:00:00Z",
    });

    const live = await buildLiveTapeSnapshot(store, Date.parse("2026-12-03T06:00:00Z"));
    const tslaonLive = live.rows.find((r) => r.symbol === "TSLAon")!;
    const nvdaonLive = live.rows.find((r) => r.symbol === "NVDAon")!;
    const tslaxLive = live.rows.find((r) => r.symbol === "TSLAx")!;
    expect(tslaonLive.priceReliable).toBe(false);
    expect(tslaonLive.tokenPriceUsd).toBeNull();
    expect(tslaonLive.fridayPremiumPct).toBeNull();
    expect(nvdaonLive.priceReliable).toBe(false);
    expect(nvdaonLive.tokenPriceUsd).toBeNull();
    expect(tslaxLive.priceReliable).toBe(true);
    expect(tslaxLive.tokenPriceUsd).toBeCloseTo(425.1, 2);

    for (const path of ["/", "/live", "/overnight", "/stocks/TSLAon", "/stocks/NVDAon"]) {
      const html = await (await handleRequest(new Request(`http://localhost${path}`), {}, store)).text();
      expect(html).toContain("No reliable pool price");
      expect(html).not.toContain("$136.90");
      expect(html).not.toContain("-67.9%");
      expect(html).not.toContain("$174.61");
    }

    // Verify Monday note refuses to use implausible basis rows
    expect(() => buildMondayNoteMetrics(windows[0].id, obs)).toThrow();
  });
});
