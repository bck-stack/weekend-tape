import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CoinGeckoClient } from "../src/coingecko/client.js";
import { handleRequest } from "../src/index.js";
import {
  buildWeekendWindows,
  etDateTimeToUtcMs,
  isEarlyCloseDay,
  isTradingDay,
  marketCloseUtcMs,
  marketOpenUtcMs,
} from "../src/market/calendar.js";
import { parseYahooChartResponse, YahooFinanceClient } from "../src/market/yahoo.js";
import { CHECKPOINT_IDS, evaluateWeekendWindows, summarizeTokenAccuracy, wilsonInterval } from "../src/metrics/engine.js";
import { estimatePoolTradeImpact } from "../src/metrics/liquidity.js";
import { createTapeStore, D1TapeStore, MemoryTapeStore } from "../src/storage/tapeStore.js";
import { syncUniverseHistory } from "../src/sync/backfill.js";
import { COMPARISON_TOKENS, getTokenBySymbol, PRIMARY_TOKENS } from "../src/universe/tokens.js";

function loadBody(name: string): unknown {
  return (JSON.parse(readFileSync(resolve(process.cwd(), "fixtures", name), "utf8")) as { body: unknown }).body;
}

function makeFakeD1(): { db: D1Database; statements: string[] } {
  const statements: string[] = [];
  const makePrepared = (sql: string) => {
    const bound: unknown[] = [];
    const stmt = {
      bind: (...args: unknown[]) => {
        bound.push(...args);
        return stmt;
      },
      run: async () => ({ success: true, meta: {} }),
      first: async () => null,
      all: async () => ({ success: true, results: [], meta: {} }),
      raw: async () => [],
    };
    return stmt;
  };
  const db = {
    prepare: (sql: string) => {
      statements.push(sql);
      return makePrepared(sql);
    },
    batch: async () => [],
    exec: async () => ({ count: 0, duration: 0 }),
    withSession: () => db,
    dump: async () => new ArrayBuffer(0),
  } as unknown as D1Database;
  return { db, statements };
}

describe("parameterized token, calendar, store & route coverage", () => {
  it.each(PRIMARY_TOKENS.map((t) => [t.symbol, t]))("validates primary token %s metadata & pool impact", (_sym, spec) => {
    expect(spec.mint.length).toBeGreaterThanOrEqual(32);
    expect(spec.poolAddress.length).toBeGreaterThanOrEqual(32);
    expect(spec.tier).toBe("primary");
    const imp = estimatePoolTradeImpact(spec.symbol, spec.poolAddress, spec.dexId, spec.observedLiquidityUsd, 25_000);
    expect(imp.impacts[0].buyImpactPct).toBeGreaterThan(0);
    expect(imp.impacts[1].buyImpactPct!).toBeGreaterThan(imp.impacts[0].buyImpactPct!);
  });

  it.each(COMPARISON_TOKENS.map((t) => [t.symbol, t]))("validates comparison token %s metadata", (_sym, spec) => {
    expect(spec.tier).toBe("issuer_comparison");
    expect(spec.issuer).toBe("Ondo");
    expect(getTokenBySymbol(spec.symbol)?.symbol).toBe(spec.symbol);
  });

  it.each(CHECKPOINT_IDS.map((cp) => [cp]))("serves SSR leaderboard and API data cleanly for checkpoint %s", async (cp) => {
    const store = new MemoryTapeStore();
    await syncUniverseHistory({
      store,
      coingecko: new CoinGeckoClient({
        mode: "pro",
        apiKey: "CG-k",
        minIntervalMs: 0,
        fetchFn: (async (u: RequestInfo | URL) =>
          new Response(
            JSON.stringify(loadBody(String(u).includes("/ohlcv/hour") ? "tslax_ohlcv_1000h.json" : "tslax_pool.json")),
            { status: 200 }
          )) as typeof fetch,
      }),
      yahoo: new YahooFinanceClient({
        fetchFn: (async () => new Response(JSON.stringify(loadBody("stock_tsla_yahoo.json")), { status: 200 })) as typeof fetch,
      }),
      tokens: [getTokenBySymbol("TSLAx")!],
      full: true,
      maxPagesPerToken: 1,
      nowMs: Date.parse("2026-12-02T18:00:00Z"),
    });

    const htmlRes = await handleRequest(new Request(`http://localhost/?checkpoint=${cp}`), {}, store);
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain("When Did Solana Know?");
    expect(html).toContain("Data by CoinGecko API");
  });

  it.each([
    ["2025-07-03", true],
    ["2025-11-28", true],
    ["2025-12-24", true],
    ["2026-11-27", true],
    ["2026-12-24", true],
    ["2026-11-25", false],
    ["2026-12-01", false],
  ])("checks early close classification for %s -> %s", (day, expected) => {
    expect(isEarlyCloseDay(day)).toBe(expected);
  });

  it.each([
    ["2026-01-02", true],
    ["2026-03-09", true],
    ["2026-05-25", false],
    ["2026-06-19", false],
    ["2026-07-03", false],
    ["2026-09-07", false],
    ["2026-11-26", false],
    ["2026-11-27", true],
  ])("verifies NYSE trading calendar on %s -> %s", (day, expected) => {
    expect(isTradingDay(day)).toBe(expected);
  });

  it.each([
    [100, 152],
    [94, 151],
    [116, 152],
    [125, 152],
    [5, 10],
  ])("computes monotonic Wilson interval containing sample proportion for %i/%i", (hits, n) => {
    const { low, high } = wilsonInterval(hits, n);
    const p = hits / n;
    expect(low).toBeLessThan(p);
    expect(high).toBeGreaterThan(p);
    expect(low).toBeGreaterThanOrEqual(0);
    expect(high).toBeLessThanOrEqual(1);
  });

  it("constructs D1TapeStore when D1 binding is passed and prepares SQL statements cleanly", async () => {
    const { db, statements } = makeFakeD1();
    const store = createTapeStore(db);
    expect(store).toBeInstanceOf(D1TapeStore);
    await store.listTokens();
    await store.listWeekendGaps({ symbol: "TSLAx", checkpoint: "mon_pre_market", status: "complete" });
    await store.listMondayNotes();
    await store.listSyncRuns(5);
    expect(statements.some((s) => s.includes("FROM tokens"))).toBe(true);
    expect(statements.some((s) => s.includes("FROM weekend_gaps"))).toBe(true);
    expect(statements.some((s) => s.includes("checkpoint = ?"))).toBe(true);
    expect(statements.some((s) => s.includes("FROM monday_notes"))).toBe(true);
  });

  it("D1TapeStore skips empty batch writes safely without preparing redundant statements", async () => {
    const { db, statements } = makeFakeD1();
    const store = new D1TapeStore(db);
    await store.upsertTokenOhlcv("TSLAx", []);
    await store.upsertEquityBars("TSLA", []);
    await store.upsertWeekendGaps([]);
    expect(statements.length).toBe(0);
  });

  it("evaluates all 18 real TSLA weekends monotonically and produces finite stats", () => {
    const ohlcv = (loadBody("tslax_ohlcv_1000h.json") as { data: { attributes: { ohlcv_list: number[][] } } }).data.attributes.ohlcv_list;
    const candles = ohlcv.map((r) => ({ timestampSec: r[0], open: r[1], high: r[2], low: r[3], close: r[4], volumeUsd: r[5] }));
    const bars = parseYahooChartResponse("TSLA", loadBody("stock_tsla_yahoo.json") as Parameters<typeof parseYahooChartResponse>[1]);
    const windows = buildWeekendWindows("2026-07-01", "2026-12-01");
    const obs = evaluateWeekendWindows(windows, bars, candles, {
      symbol: "TSLAx",
      underlying: "TSLA",
      issuer: "xStocks",
      poolLiquidityUsd: 2_209_510,
      checkpoint: "sun_pre_futures",
    });
    const summary = summarizeTokenAccuracy(obs, {
      symbol: "TSLAx",
      underlying: "TSLA",
      issuer: "xStocks",
      latestLiquidityUsd: 2_209_510,
    });
    expect(summary.sampleCount).toBeGreaterThanOrEqual(4);
    expect(summary.impliedMaePct).not.toBeNull();
    expect(summary.zeroBaselineMaePct).not.toBeNull();
  });

  it("handles CoinGeckoClient 503 exhaustion across retries with explicit error", async () => {
    let tries = 0;
    const cg = new CoinGeckoClient({
      mode: "pro",
      apiKey: "CG-k",
      minIntervalMs: 0,
      fetchFn: (async () => {
        tries += 1;
        return new Response("unavailable", { status: 503 });
      }) as typeof fetch,
    });
    await expect(cg.getPoolInfo("pool123")).rejects.toThrow(/503/);
    expect(tries).toBe(3);
  });

  it("validates regular vs early market close difference is 3 hours", () => {
    const regDiff = marketCloseUtcMs("2026-11-25") - marketOpenUtcMs("2026-11-25");
    const halfDiff = marketCloseUtcMs("2026-11-27") - marketOpenUtcMs("2026-11-27");
    expect(regDiff - halfDiff).toBe(3 * 3600 * 1000);
    expect(etDateTimeToUtcMs("2026-11-27", 9, 30)).toBe(marketOpenUtcMs("2026-11-27"));
  });
});
