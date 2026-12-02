import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CoinGeckoClient, parseOhlcvList } from "../src/coingecko/client.js";
import {
  COMPARISON_TOKENS,
  PRIMARY_TOKENS,
  TOKEN_UNIVERSE,
  getIssuerComparisonPairs,
  getTokenBySymbol,
  getTokensForUnderlying,
} from "../src/universe/tokens.js";

function loadFixture(name: string): { body: unknown } {
  const raw = readFileSync(resolve(process.cwd(), "fixtures", name), "utf8");
  return JSON.parse(raw) as { body: unknown };
}

describe("tokenized stock universe", () => {
  it("contains 9 primary xStocks pools and 2 Ondo comparison pools with unique identifiers", () => {
    expect(PRIMARY_TOKENS.length).toBe(9);
    expect(COMPARISON_TOKENS.length).toBe(2);
    expect(new Set(TOKEN_UNIVERSE.map((t) => t.symbol)).size).toBe(TOKEN_UNIVERSE.length);
    expect(new Set(TOKEN_UNIVERSE.map((t) => t.mint)).size).toBe(TOKEN_UNIVERSE.length);
    expect(new Set(TOKEN_UNIVERSE.map((t) => t.poolAddress)).size).toBe(TOKEN_UNIVERSE.length);
  });

  it("exposes cross-issuer comparison pairs for TSLA and NVDA", () => {
    const pairs = getIssuerComparisonPairs();
    expect(pairs.map((p) => p.underlying).sort()).toEqual(["NVDA", "TSLA"]);
    expect(getTokensForUnderlying("TSLA").map((t) => t.symbol).sort()).toEqual(["TSLAon", "TSLAx"]);
    expect(getTokenBySymbol("tslax")?.poolAddress).toBe("8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF");
  });
});

describe("CoinGeckoClient", () => {
  it("parses real recorded TSLAx pool fixture", async () => {
    const fixture = loadFixture("tslax_pool.json");
    const calls: Array<{ url: string; headers: HeadersInit | undefined }> = [];
    const client = new CoinGeckoClient({
      mode: "pro",
      apiKey: "CG-test-key",
      minIntervalMs: 0,
      fetchFn: (async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), headers: init?.headers });
        return new Response(JSON.stringify(fixture.body), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }) as typeof fetch,
    });

    const pool = await client.getPoolInfo("8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF");
    expect(pool.name).toBe("TSLAx / USDC");
    expect(pool.baseMint).toBe("XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB");
    expect(pool.dexId).toBe("raydium-clmm");
    expect(pool.reserveInUsd).toBeCloseTo(2209509.7557, 2);
    expect(pool.priceUsd).toBeGreaterThan(400);
    expect(calls[0].url).toContain("https://pro-api.coingecko.com/api/v3/onchain/networks/solana/pools/");
    expect((calls[0].headers as Record<string, string>)["x-cg-pro-api-key"]).toBe("CG-test-key");
  });

  it("parses real recorded TSLAx hourly OHLCV fixture in ascending chronological order", async () => {
    const fixture = loadFixture("tslax_ohlcv_hour.json");
    const client = new CoinGeckoClient({
      mode: "x402",
      minIntervalMs: 0,
      fetchFn: (async (input: RequestInfo | URL) => {
        expect(String(input)).toContain("https://pro-api.coingecko.com/api/v3/x402/");
        return new Response(JSON.stringify(fixture.body), { status: 200 });
      }) as typeof fetch,
    });

    const candles = await client.getPoolOhlcvHours("8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF", {
      limit: 168,
    });
    expect(candles.length).toBeGreaterThan(24);
    for (let i = 1; i < candles.length; i += 1) {
      expect(candles[i].timestampSec).toBeGreaterThan(candles[i - 1].timestampSec);
      expect(candles[i].close).toBeGreaterThan(0);
    }
  });

  it("handles duplicate or unordered OHLCV rows deterministically", () => {
    const parsed = parseOhlcvList([
      [2000, 10, 11, 9, 10.5, 500],
      [1000, 9, 10, 8, 9.5, 250],
      [2000, 10, 11, 9, 10.8, 600],
    ]);
    expect(parsed).toEqual([
      { timestampSec: 1000, open: 9, high: 10, low: 8, close: 9.5, volumeUsd: 250 },
      { timestampSec: 2000, open: 10, high: 11, low: 9, close: 10.8, volumeUsd: 600 },
    ]);
  });
});
