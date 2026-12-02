import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CoinGeckoClient } from "../src/coingecko/client.js";
import { YahooFinanceClient } from "../src/market/yahoo.js";
import { MemoryTapeStore } from "../src/storage/tapeStore.js";
import { buildLiveTapeSnapshot, syncUniverseHistory } from "../src/sync/backfill.js";
import { getTokenBySymbol } from "../src/universe/tokens.js";

function loadFixtureBody(name: string): unknown {
  const raw = readFileSync(resolve(process.cwd(), "fixtures", name), "utf8");
  return (JSON.parse(raw) as { body: unknown }).body;
}

describe("backfill pipeline and incremental sync", () => {
  it("runs full backfill then idempotent incremental sync with zero duplicate rows", async () => {
    const tslaxSpec = getTokenBySymbol("TSLAx")!;
    const poolBody = loadFixtureBody("tslax_pool.json");
    const ohlcvBody = loadFixtureBody("tslax_ohlcv_1000h.json");
    const stockBody = loadFixtureBody("stock_tsla_yahoo.json");

    const store = new MemoryTapeStore();
    const cg = new CoinGeckoClient({
      mode: "pro",
      apiKey: "CG-test",
      minIntervalMs: 0,
      fetchFn: (async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes("/ohlcv/hour")) {
          return new Response(JSON.stringify(ohlcvBody), { status: 200 });
        }
        return new Response(JSON.stringify(poolBody), { status: 200 });
      }) as typeof fetch,
    });
    const yahoo = new YahooFinanceClient({
      fetchFn: (async () => new Response(JSON.stringify(stockBody), { status: 200 })) as typeof fetch,
    });

    const firstRun = await syncUniverseHistory({
      store,
      coingecko: cg,
      yahoo,
      tokens: [tslaxSpec],
      full: true,
      maxPagesPerToken: 1,
      nowMs: Date.parse("2026-12-02T18:00:00Z"),
    });
    expect(firstRun.errors).toEqual([]);
    expect(firstRun.tokensSynced).toBe(1);
    expect(firstRun.gapsComputed).toBeGreaterThanOrEqual(5);

    const gapsAfterFirst = await store.listWeekendGaps({ symbol: "TSLAx" });
    const checkpointsSeen = new Set(gapsAfterFirst.map((g) => g.checkpoint));
    expect(checkpointsSeen.size).toBe(4);
    const candlesAfterFirst = await store.getTokenOhlcv("TSLAx");

    // Incremental second run must not duplicate candles or gaps
    const secondRun = await syncUniverseHistory({
      store,
      coingecko: cg,
      yahoo,
      tokens: [tslaxSpec],
      full: false,
      maxPagesPerToken: 1,
      nowMs: Date.parse("2026-12-02T18:15:00Z"),
    });
    expect(secondRun.errors).toEqual([]);
    const gapsAfterSecond = await store.listWeekendGaps({ symbol: "TSLAx" });
    const candlesAfterSecond = await store.getTokenOhlcv("TSLAx");

    expect(gapsAfterSecond.length).toBe(gapsAfterFirst.length);
    expect(candlesAfterSecond.length).toBe(candlesAfterFirst.length);
    expect((await store.listSyncRuns()).length).toBe(2);
  });

  it("produces live weekend tape snapshot during weekend hours and switches cleanly on Monday open", async () => {
    const tslaxSpec = getTokenBySymbol("TSLAx")!;
    const poolBody = loadFixtureBody("tslax_pool.json");
    const ohlcvBody = loadFixtureBody("tslax_ohlcv_1000h.json");
    const stockBody = loadFixtureBody("stock_tsla_yahoo.json");

    const store = new MemoryTapeStore();
    await syncUniverseHistory({
      store,
      coingecko: new CoinGeckoClient({
        mode: "pro",
        apiKey: "CG-test",
        minIntervalMs: 0,
        fetchFn: (async (u: RequestInfo | URL) =>
          new Response(JSON.stringify(String(u).includes("/ohlcv/hour") ? ohlcvBody : poolBody), {
            status: 200,
          })) as typeof fetch,
      }),
      yahoo: new YahooFinanceClient({
        fetchFn: (async () => new Response(JSON.stringify(stockBody), { status: 200 })) as typeof fetch,
      }),
      tokens: [tslaxSpec],
      full: true,
      maxPagesPerToken: 1,
      nowMs: Date.parse("2026-12-02T18:00:00Z"),
    });

    // Sunday during Black Friday -> Mon Nov 30 weekend
    const weekendSnap = await buildLiveTapeSnapshot(store, Date.parse("2026-11-29T18:00:00Z"));
    expect(weekendSnap.mode).toBe("weekend_live");
    const tslaRow = weekendSnap.rows.find((r) => r.symbol === "TSLAx")!;
    expect(tslaRow.lastStockClose).toBe(400);
    expect(tslaRow.weekendVolumeUsd).toBeGreaterThan(100_000);
    expect(tslaRow.hourlySeries.length).toBeGreaterThan(10);

    // Tuesday regular US equity hours
    const marketSnap = await buildLiveTapeSnapshot(store, Date.parse("2026-12-01T16:00:00Z"));
    expect(marketSnap.mode).toBe("open_market");
  });
});
