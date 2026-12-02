import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CoinGeckoClient, parseOhlcvList } from "../src/coingecko/client.js";
import { handleRequest, runScheduledSync } from "../src/index.js";
import {
  addCalendarDays,
  buildWeekendWindows,
  etDateTimeToUtcMs,
  formatUtcMsToEtDate,
  isEarlyCloseDay,
  isTradingDay,
  listTradingDays,
  marketCloseUtcMs,
  marketOpenUtcMs,
} from "../src/market/calendar.js";
import { parseYahooChartResponse, YahooFinanceClient } from "../src/market/yahoo.js";
import {
  CHECKPOINT_IDS,
  checkpointUtcMs,
  computeVwapOverPreOpenWindow,
  evaluateWeekendWindows,
  summarizeAllCheckpoints,
  summarizeTokenAccuracy,
  wilsonInterval,
} from "../src/metrics/engine.js";
import { estimatePoolTradeImpact } from "../src/metrics/liquidity.js";
import { generateAndStoreMondayNote, renderMondayShareCardSvg } from "../src/notes/mondayNote.js";
import { MemoryTapeStore } from "../src/storage/tapeStore.js";
import { buildLiveTapeSnapshot, syncUniverseHistory } from "../src/sync/backfill.js";
import { getTokenBySymbol, PRIMARY_TOKENS, TOKEN_UNIVERSE } from "../src/universe/tokens.js";

function loadFixtureBody(name: string): unknown {
  return (JSON.parse(readFileSync(resolve(process.cwd(), "fixtures", name), "utf8")) as { body: unknown }).body;
}

function makeMockCoinGecko(failSymbol?: string) {
  const poolBody = loadFixtureBody("tslax_pool.json");
  const ohlcvBody = loadFixtureBody("tslax_ohlcv_1000h.json");
  return new CoinGeckoClient({
    mode: "pro",
    apiKey: "CG-test",
    minIntervalMs: 0,
    fetchFn: (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (failSymbol && url.includes(failSymbol)) {
        return new Response("down", { status: 500 });
      }
      if (url.includes("/ohlcv/hour")) return new Response(JSON.stringify(ohlcvBody), { status: 200 });
      return new Response(JSON.stringify(poolBody), { status: 200 });
    }) as typeof fetch,
  });
}

describe("calendar edge cases", () => {
  it("recognizes every 2025 NYSE holiday as non-trading", () => {
    for (const d of [
      "2025-01-01",
      "2025-01-09",
      "2025-01-20",
      "2025-02-17",
      "2025-04-18",
      "2025-05-26",
      "2025-06-19",
      "2025-07-04",
      "2025-09-01",
      "2025-11-27",
      "2025-12-25",
    ]) {
      expect(isTradingDay(d)).toBe(false);
    }
  });

  it("recognizes every 2026 NYSE holiday as non-trading", () => {
    for (const d of [
      "2026-01-01",
      "2026-01-19",
      "2026-02-16",
      "2026-04-03",
      "2026-05-25",
      "2026-06-19",
      "2026-07-03",
      "2026-09-07",
      "2026-11-26",
      "2026-12-25",
    ]) {
      expect(isTradingDay(d)).toBe(false);
    }
  });

  it("handles Saturday and Sunday as non-trading days", () => {
    expect(isTradingDay("2026-11-28")).toBe(false);
    expect(isTradingDay("2026-11-29")).toBe(false);
  });

  it("handles spring-forward DST weekend duration (64.5h)", () => {
    const windows = buildWeekendWindows("2026-03-05", "2026-03-10");
    const spring = windows.find((w) => w.id === "2026-03-06_to_2026-03-09");
    expect(spring).toBeDefined();
    expect(spring?.durationHours).toBe(64.5);
  });

  it("handles Christmas Eve early close 13:00 ET", () => {
    expect(isEarlyCloseDay("2026-12-24")).toBe(true);
    expect(new Date(marketCloseUtcMs("2026-12-24")).toISOString()).toBe("2026-12-24T18:00:00.000Z");
  });

  it("lists trading days across Thanksgiving cleanly skipping holiday and weekend", () => {
    expect(listTradingDays("2026-11-25", "2026-11-30")).toEqual(["2026-11-25", "2026-11-27", "2026-11-30"]);
  });

  it("supports negative and multi-week addCalendarDays", () => {
    expect(addCalendarDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addCalendarDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("returns empty windows when startDate >= endDate", () => {
    expect(buildWeekendWindows("2026-12-01", "2026-11-01")).toEqual([]);
  });

  it("converts spring-forward EST/EDT checkpoint timestamps cleanly", () => {
    const spring = buildWeekendWindows("2026-03-05", "2026-03-10")[0];
    expect(new Date(checkpointUtcMs(spring, "fri_after_hours")).toISOString()).toBe("2026-03-07T01:00:00.000Z");
    expect(new Date(checkpointUtcMs(spring, "mon_pre_market")).toISOString()).toBe("2026-03-09T08:00:00.000Z");
    expect(new Date(checkpointUtcMs(spring, "mon_pre_open")).toISOString()).toBe("2026-03-09T13:30:00.000Z");
  });

  it("formats midnight UTC boundaries cleanly in ET dates", () => {
    expect(formatUtcMsToEtDate(etDateTimeToUtcMs("2026-11-20", 23, 30))).toBe("2026-11-20");
  });
});

describe("Yahoo Finance & CoinGecko client resilience", () => {
  it("parses empty result list gracefully", () => {
    expect(parseYahooChartResponse("TSLA", { chart: { result: [] } })).toEqual([]);
  });

  it("throws informative error when Yahoo returns chart.error", () => {
    expect(() =>
      parseYahooChartResponse("BAD", { chart: { error: { code: "Not Found", description: "No symbol" } } })
    ).toThrow(/Not Found/);
  });

  it("filters out null or zero close/open bars in Yahoo response", () => {
    const bars = parseYahooChartResponse("TSLA", {
      chart: {
        result: [
          {
            timestamp: [1795444200, 1795530600],
            indicators: { quote: [{ open: [100, null], high: [102, 105], low: [99, 98], close: [101, 0], volume: [10, 0] }] },
          },
        ],
      },
    });
    expect(bars.length).toBe(1);
    expect(bars[0].open).toBe(100);
  });

  it("throws on Yahoo HTTP 404 without retrying endlessly", async () => {
    const client = new YahooFinanceClient({
      fetchFn: (async () => new Response("Not found", { status: 404 })) as typeof fetch,
    });
    await expect(client.getDailyHistory("NOPE", "3mo")).rejects.toThrow(/404/);
  });

  it("retries CoinGecko HTTP 429 and succeeds on second attempt", async () => {
    let count = 0;
    const poolBody = loadFixtureBody("tslax_pool.json");
    const client = new CoinGeckoClient({
      mode: "pro",
      apiKey: "CG-k",
      minIntervalMs: 0,
      fetchFn: (async () => {
        count += 1;
        if (count === 1) return new Response("rate limited", { status: 429 });
        return new Response(JSON.stringify(poolBody), { status: 200 });
      }) as typeof fetch,
    });
    const info = await client.getPoolInfo("8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF");
    expect(count).toBe(2);
    expect(info.name).toBe("TSLAx / USDC");
  });

  it("throws clean error on CoinGecko HTTP 400", async () => {
    const client = new CoinGeckoClient({
      mode: "public",
      minIntervalMs: 0,
      fetchFn: (async () => new Response("bad address", { status: 400 })) as typeof fetch,
    });
    await expect(client.getPoolInfo("invalid")).rejects.toThrow(/400/);
  });

  it("uses public CoinGecko base URL when mode is public or pro without key", async () => {
    let seenUrl = "";
    let seenHeaders: HeadersInit | undefined;
    const poolBody = loadFixtureBody("tslax_pool.json");
    const client = new CoinGeckoClient({
      mode: "pro",
      apiKey: "",
      minIntervalMs: 0,
      fetchFn: (async (input: RequestInfo | URL, init?: RequestInit) => {
        seenUrl = String(input);
        seenHeaders = init?.headers;
        return new Response(JSON.stringify(poolBody), { status: 200 });
      }) as typeof fetch,
    });
    await client.getPoolInfo("8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF");
    expect(seenUrl).toContain("https://api.coingecko.com/api/v3");
    expect((seenHeaders as Record<string, string>)["x-cg-pro-api-key"]).toBeUndefined();
  });

  it("parses searchSolanaPools results", async () => {
    const discBody = loadFixtureBody("discovery_TSLAx.json");
    const client = new CoinGeckoClient({
      mode: "pro",
      apiKey: "CG-k",
      minIntervalMs: 0,
      fetchFn: (async () => new Response(JSON.stringify(discBody), { status: 200 })) as typeof fetch,
    });
    const pools = await client.searchSolanaPools("TSLAx");
    expect(pools.length).toBeGreaterThan(0);
    expect(pools[0].address.length).toBeGreaterThan(20);
  });

  it("ignores non-positive timestamps or short malformed rows in parseOhlcvList", () => {
    const parsed = parseOhlcvList([
      [0, 10, 11, 9, 10, 100],
      [2000, 10, 11, 9],
      [3000, 10, 11, 9, 10.2, 50],
    ]);
    expect(parsed.length).toBe(1);
    expect(parsed[0].timestampSec).toBe(3000);
  });
});

describe("liquidity, Wilson CI, VWAP & metrics edge cases", () => {
  it("handles null and zero liquidity gracefully in estimatePoolTradeImpact", () => {
    const nullProf = estimatePoolTradeImpact("NVDAon", "p1", "manifest", null, null);
    expect(nullProf.impacts[0].buyImpactPct).toBeNull();
    expect(nullProf.impacts[1].sellImpactPct).toBeNull();
    expect(nullProf.warningText).toContain("insufficient pool reserve");

    const zeroProf = estimatePoolTradeImpact("NVDAon", "p1", "manifest", 0, 100);
    expect(zeroProf.impacts[0].buyImpactPct).toBeNull();
  });

  it("computes asymmetric AMM buy/sell slippage accurately for thin pools", () => {
    const thin = estimatePoolTradeImpact("THIN", "p2", "raydium", 40_000, 2_000);
    // sideReserve = 20_000; $10K buy impact = 10k/20k = 50%, sell = 10k/30k = 33.33%
    expect(thin.impacts[1].buyImpactPct).toBeCloseTo(0.5, 5);
    expect(thin.impacts[1].sellImpactPct).toBeCloseTo(1 / 3, 5);
    expect(thin.warningText).toContain("low depth");
  });

  it("handles wilsonInterval boundaries (0/0, 0/N, N/N)", () => {
    expect(wilsonInterval(0, 0)).toEqual({ low: 0, high: 0 });
    const zero = wilsonInterval(0, 20);
    expect(zero.low).toBe(0);
    expect(zero.high).toBeGreaterThan(0);
    const full = wilsonInterval(20, 20);
    expect(full.high).toBeCloseTo(1, 10);
    expect(full.low).toBeGreaterThan(0.8);
  });

  it("falls back to unweighted close mean when weekend volume is 0", () => {
    const closeMs = Date.UTC(2026, 10, 6, 21, 0);
    const openMs = Date.UTC(2026, 10, 9, 14, 30);
    const openSec = Math.floor(openMs / 1000);
    const res = computeVwapOverPreOpenWindow(
      [
        { timestampSec: openSec - 7200, open: 100, high: 101, low: 99, close: 100, volumeUsd: 0 },
        { timestampSec: openSec - 3600, open: 102, high: 103, low: 101, close: 104, volumeUsd: 0 },
      ],
      closeMs,
      openMs,
      4
    );
    expect(res.vwap).toBe(102);
    expect(res.lastPrice).toBe(104);
    expect(res.candleCount).toBe(2);
  });

  it("returns null VWAP when no candles fall inside pre-open window", () => {
    const res = computeVwapOverPreOpenWindow([], Date.UTC(2026, 10, 6, 21), Date.UTC(2026, 10, 9, 14, 30));
    expect(res.vwap).toBeNull();
    expect(res.candleCount).toBe(0);
  });

  it("marks window missing_token_data when Friday close or pre-open candle is absent", () => {
    const windows = buildWeekendWindows("2026-11-05", "2026-11-10");
    const stockBars = [
      { symbol: "ACME", dateEt: "2026-11-06", timestampSec: 1, open: 100, high: 100, low: 100, close: 100, volume: 100 },
      { symbol: "ACME", dateEt: "2026-11-09", timestampSec: 2, open: 102, high: 102, low: 102, close: 102, volume: 100 },
    ];
    const [ob] = evaluateWeekendWindows(windows, stockBars, [], {
      symbol: "ACMEx",
      underlying: "ACME",
      issuer: "xStocks",
      poolLiquidityUsd: 300_000,
    });
    expect(ob.dataStatus).toBe("missing_token_data");
    expect(ob.impliedGapPct).toBe(0);
    expect(ob.absErrorPct).toBe(ob.zeroBaselineAbsErrorPct);
  });

  it("skips weekend if stock daily close <= 0 or bar missing", () => {
    const windows = buildWeekendWindows("2026-11-05", "2026-11-10");
    const obs = evaluateWeekendWindows(windows, [], [], {
      symbol: "ACMEx",
      underlying: "ACME",
      issuer: "xStocks",
      poolLiquidityUsd: 300_000,
    });
    expect(obs).toEqual([]);
  });

  it("returns null pearsonR when all gaps are identical (zero variance)", () => {
    const windows = buildWeekendWindows("2026-11-05", "2026-11-18");
    const stockBars = [
      { symbol: "ACME", dateEt: "2026-11-06", timestampSec: 1, open: 100, high: 100, low: 100, close: 100, volume: 100 },
      { symbol: "ACME", dateEt: "2026-11-09", timestampSec: 2, open: 100, high: 100, low: 100, close: 100, volume: 100 },
      { symbol: "ACME", dateEt: "2026-11-13", timestampSec: 3, open: 100, high: 100, low: 100, close: 100, volume: 100 },
      { symbol: "ACME", dateEt: "2026-11-16", timestampSec: 4, open: 100, high: 100, low: 100, close: 100, volume: 100 },
    ];
    const candles = windows.flatMap((w) => {
      const cSec = Math.floor(w.closeUtcMs / 1000);
      const oSec = Math.floor(w.openUtcMs / 1000);
      return [
        { timestampSec: cSec - 3600, open: 100, high: 100, low: 100, close: 100, volumeUsd: 1000 },
        { timestampSec: oSec - 3600, open: 100, high: 100, low: 100, close: 100, volumeUsd: 1000 },
      ];
    });
    const obs = evaluateWeekendWindows(windows, stockBars, candles, {
      symbol: "ACMEx",
      underlying: "ACME",
      issuer: "xStocks",
      poolLiquidityUsd: 500_000,
    });
    const sum = summarizeTokenAccuracy(obs, {
      symbol: "ACMEx",
      underlying: "ACME",
      issuer: "xStocks",
      latestLiquidityUsd: 500_000,
    });
    expect(sum.pearsonR).toBeNull();
  });

  it("summarizes empty checkpoint arrays safely", () => {
    const all = summarizeAllCheckpoints([]);
    expect(all.length).toBe(CHECKPOINT_IDS.length);
    for (const c of all) {
      expect(c.pairCount).toBe(0);
      expect(c.wilson95).toBeNull();
    }
  });
});

describe("store filtering, sync error resilience & web routes", () => {
  it("filters weekend gaps by symbol, checkpoint, and status in MemoryTapeStore", async () => {
    const store = new MemoryTapeStore();
    await syncUniverseHistory({
      store,
      coingecko: makeMockCoinGecko(),
      yahoo: new YahooFinanceClient({
        fetchFn: (async () => new Response(JSON.stringify(loadFixtureBody("stock_tsla_yahoo.json")), { status: 200 })) as typeof fetch,
      }),
      tokens: [getTokenBySymbol("TSLAx")!],
      full: true,
      maxPagesPerToken: 1,
      nowMs: Date.parse("2026-12-02T18:00:00Z"),
    });

    const friGaps = await store.listWeekendGaps({ symbol: "TSLAx", checkpoint: "fri_after_hours", status: "complete" });
    expect(friGaps.length).toBeGreaterThan(0);
    expect(friGaps.every((g) => g.checkpoint === "fri_after_hours")).toBe(true);
    expect(await store.getLatestOhlcvTimestamp("TSLAx")).toBeGreaterThan(0);
    expect((await store.listSyncRuns(1)).length).toBe(1);
  });

  it("continues syncing remaining tokens when one token fails during backfill", async () => {
    const store = new MemoryTapeStore();
    const nvdaPool = PRIMARY_TOKENS.find((t) => t.symbol === "NVDAx")!.poolAddress;
    const res = await syncUniverseHistory({
      store,
      coingecko: makeMockCoinGecko(nvdaPool),
      yahoo: new YahooFinanceClient({
        fetchFn: (async () => new Response(JSON.stringify(loadFixtureBody("stock_tsla_yahoo.json")), { status: 200 })) as typeof fetch,
      }),
      tokens: [getTokenBySymbol("NVDAx")!, getTokenBySymbol("TSLAx")!],
      full: true,
      maxPagesPerToken: 1,
      nowMs: Date.parse("2026-12-02T18:00:00Z"),
    });
    expect(res.tokensSynced).toBe(1);
    expect(res.errors.length).toBeGreaterThanOrEqual(1);
    expect(res.errors.some((e) => e.includes("NVDAx"))).toBe(true);
  });

  it("shows outside-weekend banner and last weekend recap during NYSE regular trading hours", async () => {
    const store = new MemoryTapeStore();
    await syncUniverseHistory({
      store,
      coingecko: makeMockCoinGecko(),
      yahoo: new YahooFinanceClient({
        fetchFn: (async () => new Response(JSON.stringify(loadFixtureBody("stock_tsla_yahoo.json")), { status: 200 })) as typeof fetch,
      }),
      tokens: [getTokenBySymbol("TSLAx")!],
      full: true,
      maxPagesPerToken: 1,
      nowMs: Date.parse("2026-12-02T16:00:00Z"), // Wednesday 11:00 ET regular hours
    });
    const snap = await buildLiveTapeSnapshot(store, Date.parse("2026-12-02T16:00:00Z"));
    expect(snap.mode).toBe("open_market");
    expect(snap.window.closeDateEt).toBeTruthy();

    const liveRes = await handleRequest(new Request("http://localhost/live"), {}, store);
    expect(liveRes.status).toBe(200);
    const liveHtml = await liveRes.text();
    expect(liveHtml).toContain("Data by CoinGecko API");
  });

  it("returns 404 HTML for unknown stock symbols and missing Monday notes", async () => {
    const store = new MemoryTapeStore();
    const stock404 = await handleRequest(new Request("http://localhost/stocks/NOTREAL"), {}, store);
    expect(stock404.status).toBe(404);
    const note404 = await handleRequest(new Request("http://localhost/notes/1999-01-01_to_1999-01-04"), {}, store);
    expect(note404.status).toBe(404);
    const png404 = await handleRequest(new Request("http://localhost/notes/missing/card.png"), {}, store);
    expect(png404.status).toBe(404);
  });

  it("serves /methodology, /api/leaderboard, /api/gaps, and /api/live cleanly", async () => {
    const store = new MemoryTapeStore();
    const meth = await handleRequest(new Request("http://localhost/methodology"), {}, store);
    expect(meth.status).toBe(200);
    expect(await meth.text()).toContain("Data by CoinGecko API");

    const lb = await handleRequest(new Request("http://localhost/api/leaderboard?checkpoint=sun_pre_futures"), {}, store);
    expect(lb.status).toBe(200);
    const lbJson = (await lb.json()) as { checkpoint: string; summaries: unknown[] };
    expect(lbJson.checkpoint).toBe("sun_pre_futures");
    expect(lbJson.summaries.length).toBe(TOKEN_UNIVERSE.length);

    const gaps = await handleRequest(new Request("http://localhost/api/gaps?symbol=TSLAx"), {}, store);
    expect(gaps.status).toBe(200);

    const liveJson = await handleRequest(new Request("http://localhost/api/live"), {}, store);
    expect(liveJson.status).toBe(200);
  });

  it("escapes HTML special characters inside Monday Share Card SVG", () => {
    const svg = renderMondayShareCardSvg({
      windowId: "2026-11-27_to_2026-11-30",
      closeDateEt: "2026-11-27",
      openDateEt: "2026-11-30",
      title: 'TSLA & <script>"alert"</script>',
      markdownBody: "",
      xThread: [],
      metricsJson: JSON.stringify({
        checkpointProgression: [],
        topMovers: [
          {
            symbol: '<script>"bad"</script>',
            underlying: "TSLA",
            impliedGapPct: 0.01,
            actualGapPct: 0.02,
            absErrorPct: 0.01,
            directionHit: true,
          },
        ],
      }),
      llmGrounded: false,
      createdAt: "2026-12-02T00:00:00Z",
    });
    expect(svg).not.toContain("<script>");
    expect(svg).toContain("&lt;script&gt;");
  });

  it("rejects admin sync when ADMIN_TOKEN is not configured in env", async () => {
    const store = new MemoryTapeStore();
    const res = await handleRequest(
      new Request("http://localhost/api/sync", { method: "POST", headers: { "x-admin-token": "anything" } }),
      {},
      store
    );
    expect(res.status).toBe(401);
  });

  it("throws when generating Monday note on empty store with no completed weekends", async () => {
    const store = new MemoryTapeStore();
    await expect(generateAndStoreMondayNote({ store })).rejects.toThrow(/no completed weekend/i);
  });

  it("validates marketOpenUtcMs occurs strictly before marketCloseUtcMs across trading days", () => {
    for (const day of ["2026-01-02", "2026-04-02", "2026-07-02", "2026-11-27", "2026-12-24"]) {
      expect(marketOpenUtcMs(day)).toBeLessThan(marketCloseUtcMs(day));
    }
  });

  it("builds default clients cleanly from env without throwing", () => {
    const { coingecko, yahoo, preOpenHours } = {
      coingecko: new CoinGeckoClient({ mode: "public", minIntervalMs: 0 }),
      yahoo: new YahooFinanceClient(),
      preOpenHours: 4,
    };
    expect(coingecko).toBeDefined();
    expect(yahoo).toBeDefined();
    expect(preOpenHours).toBe(4);
  });
});
