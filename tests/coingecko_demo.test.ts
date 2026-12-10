import { describe, expect, it } from "vitest";
import { CoinGeckoClient } from "../src/coingecko/client.js";

const POOL = "PoolAddr1111111111111111111111111111111111";
const poolBody = () =>
  new Response(
    JSON.stringify({ data: { id: `solana_${POOL}`, type: "pool", attributes: { address: POOL, name: "TSLAx / USDC", reserve_in_usd: "100000" } } }),
    { status: 200 }
  );

describe("CoinGecko Demo keys", () => {
  it("demo mode sends the key to api.coingecko.com with the demo header", async () => {
    const seen: Array<{ url: string; headers: Record<string, string> }> = [];
    const client = new CoinGeckoClient({
      mode: "demo",
      apiKey: "CG-demo",
      minIntervalMs: 0,
      fetchFn: async (input, init) => {
        seen.push({ url: String(input), headers: init?.headers as Record<string, string> });
        return poolBody();
      },
    });
    await client.getPoolInfo(POOL);
    expect(seen[0].url).toBe(`https://api.coingecko.com/api/v3/onchain/networks/solana/pools/${POOL}`);
    expect(seen[0].headers["x-cg-demo-api-key"]).toBe("CG-demo");
    expect(seen[0].headers["x-cg-pro-api-key"]).toBeUndefined();
  });

  it("a Demo key configured as pro switches to the demo root after CoinGecko's error 10010, once", async () => {
    const seen: string[] = [];
    const client = new CoinGeckoClient({
      mode: "pro",
      apiKey: "CG-demo",
      minIntervalMs: 0,
      fetchFn: async (input) => {
        const url = String(input);
        seen.push(url);
        if (url.startsWith("https://pro-api.coingecko.com/")) {
          return new Response(JSON.stringify({ status: { error_code: 10010, error_message: "Invalid API Key. Wrong key type." } }), { status: 401 });
        }
        return poolBody();
      },
    });
    await client.getPoolInfo(POOL);
    await client.getPoolInfo(POOL);
    expect(seen.filter((u) => u.startsWith("https://pro-api.coingecko.com/"))).toHaveLength(1);
    expect(seen.filter((u) => u.startsWith("https://api.coingecko.com/"))).toHaveLength(2);
  });
});
