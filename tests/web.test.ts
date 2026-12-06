import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CoinGeckoClient } from "../src/coingecko/client.js";
import { handleRequest } from "../src/index.js";
import { YahooFinanceClient } from "../src/market/yahoo.js";
import { MemoryTapeStore } from "../src/storage/tapeStore.js";
import { syncUniverseHistory } from "../src/sync/backfill.js";
import { getTokenBySymbol } from "../src/universe/tokens.js";
import { formatHumanUtc } from "../src/web/layout.js";

function loadFixtureBody(name: string): unknown {
  const raw = readFileSync(resolve(process.cwd(), "fixtures", name), "utf8");
  return (JSON.parse(raw) as { body: unknown }).body;
}

describe("Weekend Tape HTML dashboard, plain language & admin routes", () => {
  // Pages pick their banner from the wall clock (weekday vs. weekend window), so the
  // weekday assertions below pin the clock instead of failing every Friday evening.
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders helpful empty state on / before backfill without public sync buttons", async () => {
    const emptyStore = new MemoryTapeStore();
    const res = await handleRequest(new Request("http://localhost/"), {}, emptyStore);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Waiting for data");
    expect(html).not.toContain("Run Initial Backfill");
    expect(html).not.toContain("Sync History");
    expect(html).toContain("Data by CoinGecko API");
  });

  it("requires x-admin-token on /api/sync and /api/notes/generate", async () => {
    const store = new MemoryTapeStore();
    const noHeader = await handleRequest(
      new Request("http://localhost/api/sync?full=1", { method: "POST" }),
      { ADMIN_TOKEN: "secret-admin" },
      store
    );
    expect(noHeader.status).toBe(401);

    const badHeader = await handleRequest(
      new Request("http://localhost/api/sync", {
        method: "POST",
        headers: { "x-admin-token": "wrong-token" },
      }),
      { ADMIN_TOKEN: "secret-admin" },
      store
    );
    expect(badHeader.status).toBe(401);

    const noTokenNote = await handleRequest(
      new Request("http://localhost/api/notes/generate", { method: "POST" }),
      { ADMIN_TOKEN: "secret-admin" },
      store
    );
    expect(noTokenNote.status).toBe(401);
  });

  it("uses plain language (no MAE/Pearson/Edge on /), shows ladder hero, checkpoint tabs, and liquidity impacts", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T18:00:00Z")); // Wednesday, market open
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
    expect(dashHtml).toContain("When Did Solana Know?");
    expect(dashHtml).toContain("Weekends are shared across stocks");
    expect(dashHtml).toContain("Accuracy Leaderboard by Token (Mon 04:00 ET)");
    expect(dashHtml).toContain("TSLAx");
    expect(dashHtml).toContain("hero-ladder-mobile");
    expect(dashHtml).not.toContain("Cross-Issuer Comparison (Raydium AMM vs. Manifest CLOB)");
    expect(dashHtml).toContain("Data by CoinGecko API");
    expect(dashHtml).toMatch(/property="og:image" content="http:\/\/localhost\/notes\/[^"]+\/card\.png"/);

    // Plain language check: no visible MAE, Pearson, Edge strings or "Benchmark" heading on /
    const visibleBody = dashHtml.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "");
    expect(visibleBody).not.toMatch(/\bMAE\b/);
    expect(visibleBody).not.toMatch(/\bPearson\b/i);
    expect(visibleBody).not.toMatch(/\bEdge\b/);
    expect(visibleBody).not.toMatch(/<h[1-6][^>]*>[^<]*Benchmark\s*<\/h[1-6]>/i);

    const liveRes = await handleRequest(new Request("http://localhost/live"), {}, store);
    expect(liveRes.status).toBe(200);
    const liveHtml = await liveRes.text();
    expect(liveHtml).toContain("Live Weekend Tape");
    expect(liveHtml).toContain("Low Liquidity Warning");
    expect(liveHtml).toContain("Next weekend window opens Fri 16:00 ET");

    const stockRes = await handleRequest(new Request("http://localhost/stocks/TSLAx"), {}, store);
    expect(stockRes.status).toBe(200);
    const stockHtml = await stockRes.text();
    expect(stockHtml).toContain("&larr; Back to Leaderboard");
    expect(stockHtml).toContain("side-by-side issuer comparison is shown once both tracks have");
    expect(stockHtml).toContain("Weekend Liquidity &amp; Order Impact");
    expect(stockHtml).toContain("$1.0K Order");
    expect(stockHtml).toContain("$10.0K Order");
    expect(stockHtml).toContain("Thin weekend pools move more on small orders");
    expect(stockHtml).toContain("Fri 20:00");
    expect(stockHtml).toContain("Sun 18:00");
    expect(stockHtml).toContain("Mon 04:00");
    expect(stockHtml).toContain("Mon 09:30");
    expect(stockHtml).toContain("<h3>Details</h3>");
    expect(stockHtml).toContain("Contract addresses:");
    expect(stockHtml).toContain("Pearson r");

    const missingRes = await handleRequest(new Request("http://localhost/stocks/NONEXISTENT"), {}, store);
    expect(missingRes.status).toBe(404);

    // Checks: human UTC dates & no "N/A pool depth" on CLOB sparse pages
    expect(formatHumanUtc("2026-12-02T19:24:00Z")).toBe("2 Dec, 19:24 UTC");
    const sparseStockRes = await handleRequest(new Request("http://localhost/stocks/TSLAon"), {}, store);
    expect(sparseStockRes.status).toBe(200);
    const sparseHtml = await sparseStockRes.text();
    expect(sparseHtml).not.toContain("Pool: N/A");
    expect(sparseHtml).not.toContain("N/A (CLOB / sparse)");
  });
});
