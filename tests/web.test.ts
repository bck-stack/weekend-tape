import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CoinGeckoClient } from "../src/coingecko/client.js";
import { handleRequest } from "../src/index.js";
import { YahooFinanceClient } from "../src/market/yahoo.js";
import { MemoryTapeStore } from "../src/storage/tapeStore.js";
import { syncUniverseHistory } from "../src/sync/backfill.js";
import { getTokenBySymbol } from "../src/universe/tokens.js";

function loadFixtureBody(name: string): unknown {
  const raw = readFileSync(resolve(process.cwd(), "fixtures", name), "utf8");
  return (JSON.parse(raw) as { body: unknown }).body;
}

describe("Weekend Tape HTML dashboard & routes", () => {
  it("renders helpful empty state on / before backfill", async () => {
    const emptyStore = new MemoryTapeStore();
    const res = await handleRequest(new Request("http://localhost/"), {}, emptyStore);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("No weekend gap observations stored yet");
    expect(html).toContain("Run Initial Backfill");
    expect(html).toContain("Data by CoinGecko API");
  });

  it("renders populated leaderboard, live view, and TSLAx detail page with charts and issuer comparison", async () => {
    const tslaxSpec = getTokenBySymbol("TSLAx")!;
    const store = new MemoryTapeStore();
    await syncUniverseHistory({
      store,
      coingecko: new CoinGeckoClient({
        mode: "pro",
        apiKey: "CG-test",
        minIntervalMs: 0,
        fetchFn: (async (u: RequestInfo | URL) =>
          new Response(
            JSON.stringify(
              loadFixtureBody(String(u).includes("/ohlcv/hour") ? "tslax_ohlcv_1000h.json" : "tslax_pool.json")
            ),
            { status: 200 }
          )) as typeof fetch,
      }),
      yahoo: new YahooFinanceClient({
        fetchFn: (async () =>
          new Response(JSON.stringify(loadFixtureBody("stock_tsla_yahoo.json")), {
            status: 200,
          })) as typeof fetch,
      }),
      tokens: [tslaxSpec],
      full: true,
      maxPagesPerToken: 1,
      nowMs: Date.parse("2026-12-02T18:00:00Z"),
    });

    const dashRes = await handleRequest(new Request("http://localhost/"), {}, store);
    expect(dashRes.status).toBe(200);
    const dashHtml = await dashRes.text();
    expect(dashHtml).toContain("Accuracy Leaderboard");
    expect(dashHtml).toContain("0%-Gap MAE");
    expect(dashHtml).toContain("TSLAx");
    expect(dashHtml).toContain("TSLAon");
    expect(dashHtml).toContain("Data by CoinGecko API");
    expect(dashHtml).toContain("<svg");

    const liveRes = await handleRequest(new Request("http://localhost/live"), {}, store);
    expect(liveRes.status).toBe(200);
    const liveHtml = await liveRes.text();
    expect(liveHtml).toContain("Live Weekend Tape");
    expect(liveHtml).toContain("Low Liquidity Warning");

    const stockRes = await handleRequest(new Request("http://localhost/stocks/TSLAx"), {}, store);
    expect(stockRes.status).toBe(200);
    const stockHtml = await stockRes.text();
    expect(stockHtml).toContain("TSLAx");
    expect(stockHtml).toContain("TSLAon");
    expect(stockHtml).toContain("2026-11-27");
    expect(stockHtml).toContain("13:00 ET Close");
    expect(stockHtml).toContain("Data by CoinGecko API");

    const missingRes = await handleRequest(new Request("http://localhost/stocks/NONEXISTENT"), {}, store);
    expect(missingRes.status).toBe(404);
  });
});
