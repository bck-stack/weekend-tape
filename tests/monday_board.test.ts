import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CoinGeckoClient } from "../src/coingecko/client.js";
import { YahooFinanceClient } from "../src/market/yahoo.js";
import { MemoryTapeStore } from "../src/storage/tapeStore.js";
import { buildLiveTapeSnapshot, syncUniverseHistory } from "../src/sync/backfill.js";
import { getTokenBySymbol } from "../src/universe/tokens.js";
import { formatCountdown, renderMondayBoardPage, scoreLastMonday } from "../src/web/mondayBoard.js";

const loadFixtureBody = (name: string) =>
  JSON.parse(readFileSync(resolve(process.cwd(), "fixtures", name), "utf8")).body;

async function syncedStore(): Promise<MemoryTapeStore> {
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
        new Response(JSON.stringify(String(u).includes("/ohlcv/hour") ? ohlcvBody : poolBody), { status: 200 })) as typeof fetch,
    }),
    yahoo: new YahooFinanceClient({
      fetchFn: (async () => new Response(JSON.stringify(stockBody), { status: 200 })) as typeof fetch,
    }),
    tokens: [getTokenBySymbol("TSLAx")!],
    full: true,
    maxPagesPerToken: 1,
    nowMs: Date.parse("2026-12-02T18:00:00Z"),
  });
  return store;
}

describe("Monday Call board (/monday)", () => {
  it("formats the countdown", () => {
    expect(formatCountdown(26 * 3600_000 + 5 * 60_000 + 9_000)).toBe("1d 02h 05m 09s");
    expect(formatCountdown(-1)).toBe("now");
  });

  it("during the weekend shows the countdown to the open and Solana's implied open per token", async () => {
    const store = await syncedStore();
    const nowMs = Date.parse("2026-11-29T18:00:00Z");
    const snap = await buildLiveTapeSnapshot(store, nowMs);
    const html = renderMondayBoardPage(snap, "https://tape.example", nowMs);

    expect(html).toContain("Wall Street opens Mon 30 Nov, 09:30 ET, in");
    expect(html).toContain(`data-target="${snap.window.openUtcMs}"`);
    expect(html).toContain("Solana's call for Monday's open");
    expect(html).toContain('href="/stocks/TSLAx"');
    const row = snap.rows.find((r) => r.symbol === "TSLAx")!;
    expect(row.priceReliable).toBe(true);
    expect(html).toMatch(/Solana pools point <strong>\d+ up<\/strong> and <strong>\d+ down<\/strong>/);
    // Tokens without a reliable pool price say so instead of showing a number.
    expect(html).toContain("No reliable pool price");
  });

  it("on a weekday scores the last completed Monday and offers the share card", async () => {
    const store = await syncedStore();
    const nowMs = Date.parse("2026-12-01T16:00:00Z");
    const snap = await buildLiveTapeSnapshot(store, nowMs);
    const html = renderMondayBoardPage(snap, "https://tape.example", nowMs);

    expect(html).toMatch(/Wall Street closes for the weekend Fri 4 Dec, 16:00 ET, in/);
    const score = scoreLastMonday(snap);
    // The recorded Thanksgiving weekend: TSLAx was read the right way before pre-market.
    expect(score).toEqual(expect.objectContaining({ windowId: "2026-11-27_to_2026-11-30", hits: 1, calls: 1 }));
    expect(html).toContain("Solana knew: 1 of 1 right on direction");
    expect(html).toContain("/notes/2026-11-27_to_2026-11-30/card.png");
    expect(html).toContain("https://x.com/intent/post?text=");
    expect(score!.rows.every((r) => r.checkpoint === "mon_pre_market")).toBe(true);
  });

  it("is linked from the navigation and served at /monday", async () => {
    const { handleRequest } = await import("../src/index.js");
    const store = await syncedStore();
    const res = await handleRequest(new Request("http://localhost/monday"), {}, store);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('href="/monday"');
    expect(html).toContain("Monday Call");
  });
});

describe("Biggest Monday gaps gallery", () => {
  it("ranks by the size of the real gap and shows every checkpoint's call", async () => {
    const { biggestWeekendCalls } = await import("../src/web/mondayBoard.js");
    const store = await syncedStore();
    const gaps = await store.listWeekendGaps({ status: "complete" });
    const calls = biggestWeekendCalls(gaps, 3);
    expect(calls.length).toBeGreaterThan(0);
    for (let i = 1; i < calls.length; i++) {
      expect(Math.abs(calls[i - 1].actualGapPct)).toBeGreaterThanOrEqual(Math.abs(calls[i].actualGapPct));
    }
    expect(calls[0].byCheckpoint.map((g) => g.checkpoint)).toContain("mon_pre_market");

    const { handleRequest } = await import("../src/index.js");
    const html = await (await handleRequest(new Request("http://localhost/monday"), {}, store)).text();
    expect(html).toContain("Biggest Monday gaps on record, and what Solana said");
  });
});

describe("Weekend path animation", () => {
  it("uses only candles closed between Friday's close and Monday's open, relative to Friday's pool close", async () => {
    const { weekendPath } = await import("../src/web/mondayBoard.js");
    const obs = { closeUtcMs: 1_000 * 3600_000, openUtcMs: 1_010 * 3600_000, tokenFriClosePrice: 100 };
    const candles = [
      { timestampSec: 999 * 3600, close: 99 }, // before Friday's close
      { timestampSec: 1_000 * 3600, close: 101 },
      { timestampSec: 1_005 * 3600, close: 104 },
      { timestampSec: 1_009 * 3600, close: 110 }, // closes exactly at the open: still counts
      { timestampSec: 1_010 * 3600, close: 120 }, // after the open
    ];
    const path = weekendPath(candles, obs);
    expect(path.map((p) => p.h)).toEqual([1, 6, 10]);
    expect(path.map((p) => Number(p.g.toFixed(2)))).toEqual([0.01, 0.04, 0.1]);
  });

  it("draws one animated card per scored token", async () => {
    const { weekendPath } = await import("../src/web/mondayBoard.js");
    const store = await syncedStore();
    const nowMs = Date.parse("2026-12-01T16:00:00Z");
    const snap = await buildLiveTapeSnapshot(store, nowMs);
    const score = scoreLastMonday(snap)!;
    const paths: Record<string, ReturnType<typeof weekendPath>> = {};
    for (const obs of score.rows) {
      paths[obs.symbol] = weekendPath(await store.getTokenOhlcv(obs.symbol, obs.closeUtcMs / 1000 - 3600), obs);
    }
    expect(paths.TSLAx.length).toBeGreaterThan(10);
    const html = renderMondayBoardPage(snap, "https://tape.example", nowMs, [], paths);
    expect(html).toContain("The weekend, hour by hour");
    expect(html.match(/class="wpath"/g)?.length).toBe(score.rows.length);
    expect(html).toContain("prefers-reduced-motion");
  });
});
