import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CoinGeckoClient } from "../src/coingecko/client.js";
import { handleRequest } from "../src/index.js";
import { YahooFinanceClient } from "../src/market/yahoo.js";
import {
  generateAndStoreMondayNote,
  renderMondayShareCardSvg,
  verifyNumericGrounding,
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

describe("Monday note generator & share card", () => {
  it("generates grounded Monday note, 3-post X thread, and 1200x630 share card SVG", async () => {
    const store = await createPopulatedStore();
    const note = await generateAndStoreMondayNote({
      store,
      windowId: "2026-11-27_to_2026-11-30",
    });

    expect(note.windowId).toBe("2026-11-27_to_2026-11-30");
    expect(note.llmGrounded).toBe(false);
    expect(note.xThread.length).toBe(3);
    expect(note.markdownBody).toContain("TSLAx");
    expect(note.markdownBody).toContain("+3.83%");
    expect(note.markdownBody).toContain("+3.75%");
    expect(verifyNumericGrounding(note.markdownBody, JSON.parse(note.metricsJson))).toBe(true);

    const svg = renderMondayShareCardSvg(note);
    expect(svg).toContain('width="1200" height="630"');
    expect(svg).toContain("Data by CoinGecko API");
    expect(svg).toContain("TSLAx");
  });

  it("rejects fabricated LLM numbers and keeps deterministic text, while accepting grounded LLM text", async () => {
    const store = await createPopulatedStore();

    // Hallucinated +99.99% should be rejected
    const fallbackNote = await generateAndStoreMondayNote({
      store,
      windowId: "2026-11-27_to_2026-11-30",
      openRouterApiKey: "sk-or-test",
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: "TSLAx surged +99.99% against consensus!" } }],
          }),
          { status: 200 }
        )) as typeof fetch,
    });
    expect(fallbackNote.llmGrounded).toBe(false);
    expect(fallbackNote.markdownBody).not.toContain("+99.99%");

    // Exact grounded percentage +3.83% should be accepted
    const groundedNote = await generateAndStoreMondayNote({
      store,
      windowId: "2026-11-27_to_2026-11-30",
      openRouterApiKey: "sk-or-test",
      fetchFn: (async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content:
                    "During the Thanksgiving early-close weekend, TSLAx implied +3.83% and US open printed +3.75%.",
                },
              },
            ],
          }),
          { status: 200 }
        )) as typeof fetch,
    });
    expect(groundedNote.llmGrounded).toBe(true);
    expect(groundedNote.markdownBody).toContain("Thanksgiving early-close weekend");
  });

  it("serves /notes, /notes/:id, and /notes/:id/card.svg routes", async () => {
    const store = await createPopulatedStore();
    const genRes = await handleRequest(
      new Request("http://localhost/api/notes/generate?window=2026-11-27_to_2026-11-30", {
        method: "POST",
      }),
      {},
      store
    );
    expect(genRes.status).toBe(200);

    const archiveRes = await handleRequest(new Request("http://localhost/notes"), {}, store);
    expect(archiveRes.status).toBe(200);
    expect(await archiveRes.text()).toContain("Weekend Tape Note");

    const singleRes = await handleRequest(
      new Request("http://localhost/notes/2026-11-27_to_2026-11-30"),
      {},
      store
    );
    expect(singleRes.status).toBe(200);
    const singleHtml = await singleRes.text();
    expect(singleHtml).toContain("X / Twitter Thread Draft");
    expect(singleHtml).toContain("card.svg");

    const cardRes = await handleRequest(
      new Request("http://localhost/notes/2026-11-27_to_2026-11-30/card.svg"),
      {},
      store
    );
    expect(cardRes.status).toBe(200);
    expect(cardRes.headers.get("content-type")).toContain("image/svg+xml");
    expect(await cardRes.text()).toContain("<svg");
  });
});
