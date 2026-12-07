import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CoinGeckoClient } from "../src/coingecko/client.js";
import { handleRequest } from "../src/index.js";
import { YahooFinanceClient } from "../src/market/yahoo.js";
import {
  generateAndStoreMondayNote,
  renderMondayShareCardSvg,
} from "../src/notes/mondayNote.js";
import { MemoryTapeStore } from "../src/storage/tapeStore.js";
import { syncUniverseHistory } from "../src/sync/backfill.js";
import { getTokenBySymbol } from "../src/universe/tokens.js";

function loadFixtureBody(name: string): unknown {
  const raw = readFileSync(resolve(process.cwd(), "fixtures", name), "utf8");
  return (JSON.parse(raw) as { body: unknown }).body;
}

async function createPopulatedStore() {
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
  return store;
}

describe("Monday note generator & 1200x630 PNG share card", () => {
  it("leads Monday note with the checkpoint ladder deterministically", async () => {
    const store = await createPopulatedStore();
    const note = await generateAndStoreMondayNote({
      store,
      windowId: "2026-11-27_to_2026-11-30",
    });

    expect(note.windowId).toBe("2026-11-27_to_2026-11-30");
    expect(note.llmGrounded).toBe(false);
    expect(note.xThread.length).toBe(3);
    expect(note.markdownBody).toContain("By Sunday 18:00 ET");
    expect(note.markdownBody).toContain("04:00 ET Monday");
    expect(note.markdownBody).toContain("TSLAx");

    const svg = renderMondayShareCardSvg(note);
    expect(svg).toContain('width="1200" height="630"');
    expect(svg).toContain("Data by CoinGecko API");
    expect(svg).toContain("MON 04:00 ET");
  });

  it("colours each gap on the share card by its sign, as the site's tables do", () => {
    const row = (symbol: string, implied: number, actual: number) => ({
      symbol, underlying: symbol.replace(/x$/, ""), impliedGapPct: implied, actualGapPct: actual, absErrorPct: Math.abs(implied - actual), directionHit: Math.sign(implied) === Math.sign(actual),
    });
    const metrics = {
      windowId: "w", closeDateEt: "2026-12-04", openDateEt: "2026-12-07", hitRate: 0.333,
      checkpointProgression: [],
      topMovers: [row("NVDAx", -0.017, -0.0663), row("TSLAx", 0.0024, -0.0975)],
    };
    const svg = renderMondayShareCardSvg({ metricsJson: JSON.stringify(metrics) } as never);
    // 7 Dec card showed "Solana: -1.70%" in green: a fall must read red.
    expect(svg).toContain('Solana: <tspan fill="#a62626">-1.70%</tspan>');
    expect(svg).toContain('Solana: <tspan fill="#126b3d">+0.24%</tspan>');
    expect(svg).toContain('Opened: <tspan fill="#a62626">-9.75%</tspan>');
  });

  it("serves /notes, /notes/:id with og:image/twitter:image, and 1200x630 PNG at /notes/:id/card.png", async () => {
    const store = await createPopulatedStore();
    const genRes = await handleRequest(
      new Request("http://localhost/api/notes/generate?window=2026-11-27_to_2026-11-30", {
        method: "POST",
        headers: { "x-admin-token": "adm-1" },
      }),
      { ADMIN_TOKEN: "adm-1" },
      store
    );
    expect(genRes.status).toBe(200);

    const archiveRes = await handleRequest(new Request("http://localhost/notes"), {}, store);
    expect(archiveRes.status).toBe(200);
    const archiveHtml = await archiveRes.text();
    expect(archiveHtml).toContain("Share Card PNG");
    expect(archiveHtml).toContain("card.png");

    const singleRes = await handleRequest(
      new Request("http://localhost/notes/2026-11-27_to_2026-11-30"),
      {},
      store
    );
    expect(singleRes.status).toBe(200);
    const singleHtml = await singleRes.text();
    expect(singleHtml).toContain("X / Twitter Thread Draft");
    expect(singleHtml).toContain('property="og:image" content="http://localhost/notes/2026-11-27_to_2026-11-30/card.png"');
    expect(singleHtml).toContain('name="twitter:image" content="http://localhost/notes/2026-11-27_to_2026-11-30/card.png"');

    const pngRes = await handleRequest(
      new Request("http://localhost/notes/2026-11-27_to_2026-11-30/card.png"),
      {},
      store
    );
    expect(pngRes.status).toBe(200);
    expect(pngRes.headers.get("content-type")).toBe("image/png");
    const buf = Buffer.from(await pngRes.arrayBuffer());
    // PNG magic bytes: 89 50 4E 47
    expect(buf[0]).toBe(0x89);
    expect(buf[1]).toBe(0x50);
    expect(buf[2]).toBe(0x4e);
    expect(buf[3]).toBe(0x47);
    // PNG IHDR width/height at offsets 16..24 (big-endian u32)
    expect(buf.readUInt32BE(16)).toBe(1200);
    expect(buf.readUInt32BE(20)).toBe(630);

    const svgRes = await handleRequest(
      new Request("http://localhost/notes/2026-11-27_to_2026-11-30/card.svg"),
      {},
      store
    );
    expect(svgRes.status).toBe(200);
    expect(svgRes.headers.get("content-type")).toContain("image/svg+xml");
  });
});
