import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { CoinGeckoClient } from "../src/coingecko/client.js";
import { handleRequest } from "../src/index.js";
import { buildOvernightWindows } from "../src/market/calendar.js";
import { YahooFinanceClient } from "../src/market/yahoo.js";
import { getAnalyzedNewsEvents } from "../src/metrics/events.js";
import { computeOvernightStudyFromStore } from "../src/metrics/overnight.js";
import { generateAndStoreMondayNote } from "../src/notes/mondayNote.js";
import { MemoryTapeStore } from "../src/storage/tapeStore.js";
import { syncUniverseHistory } from "../src/sync/backfill.js";
import { getTokenBySymbol } from "../src/universe/tokens.js";

function loadBody(name: string): unknown {
  return (JSON.parse(readFileSync(resolve(process.cwd(), "fixtures", name), "utf8")) as { body: unknown }).body;
}

async function seedTslaStore() {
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
  return store;
}

describe("Overnight, events, embed and Monday thread features", () => {
  it("builds weekday overnight windows (~4x frequency) and evaluates overnight checkpoints", async () => {
    const overnight = buildOvernightWindows("2026-11-01", "2026-12-01");
    expect(overnight.length).toBeGreaterThanOrEqual(14);
    expect(overnight.every((w) => w.durationHours < 48)).toBe(true);

    const store = await seedTslaStore();
    const study = await computeOvernightStudyFromStore(store, { tokens: [getTokenBySymbol("TSLAx")!] });
    expect(study.totalNights).toBeGreaterThanOrEqual(20);
    expect(study.checkpoints.length).toBe(3);

    const htmlRes = await handleRequest(new Request("http://localhost/overnight"), {}, store);
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain("Every Night, Not Only Weekends");
    expect(html).toContain("Data by CoinGecko API");

    const apiRes = await handleRequest(new Request("http://localhost/api/overnight"), {}, store);
    expect(apiRes.status).toBe(200);
    const apiJson = (await apiRes.json()) as { ok: boolean; totalNights: number };
    expect(apiJson.ok).toBe(true);
    expect(apiJson.totalNights).toBe(study.totalNights);
  });

  it("computes real 5-minute reaction speeds across 4 out-of-session events and serves /events", async () => {
    const events = getAnalyzedNewsEvents();
    expect(events.length).toBe(4);
    expect(events.some((e) => e.id === "fomc_oct_2026")).toBe(false);

    const nfp = events.find((e) => e.id === "nfp_nov_2026")!;
    expect(nfp.minutesTo50Pct).toBe(80);
    expect(nfp.minutesTo80Pct).toBe(80);

    const tsla = events.find((e) => e.id === "tsla_q3_2026")!;
    expect(tsla.minutesTo50Pct).toBe(70);
    expect(tsla.minutesTo80Pct).toBe(95);

    const res = await handleRequest(new Request("http://localhost/events"), {}, new MemoryTapeStore());
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("How Fast Does Solana Price Wall Street News?");
    expect(html).toContain("US Nonfarm Payrolls");
    expect(html).toContain("single 5-minute candle crossed both thresholds");
    expect(html).toContain("Data by CoinGecko API");

    const api = await handleRequest(new Request("http://localhost/api/events"), {}, new MemoryTapeStore());
    expect(api.status).toBe(200);
    const json = (await api.json()) as { count: number };
    expect(json.count).toBe(4);
  });

  it("serves embeddable /embed/:symbol cards and /widget.js script", async () => {
    const store = await seedTslaStore();

    const embedRes = await handleRequest(new Request("http://localhost/embed/TSLAx?theme=dark"), {}, store);
    expect(embedRes.status).toBe(200);
    expect(embedRes.headers.get("access-control-allow-origin")).toBe("*");
    const html = await embedRes.text();
    // The title depends on the day (live implied open on weekends, last call between them; next test).
    expect(html).toMatch(/TSLAx (implied <span class="wt-long">Monday <\/span>open|<span class="wt-long">last <\/span>Monday call)/);
    expect(html).toContain("Data by CoinGecko API");

    const jsRes = await handleRequest(new Request("http://localhost/widget.js"), {}, store);
    expect(jsRes.status).toBe(200);
    expect(jsRes.headers.get("content-type")).toContain("javascript");
    expect(await jsRes.text()).toContain(".weekend-tape-widget");

    const badRes = await handleRequest(new Request("http://localhost/embed/NOPE"), {}, store);
    expect(badRes.status).toBe(404);
  });

  it("states the same reading and weekend counts on /methodology and /overnight as on the home page", async () => {
    const store = await seedTslaStore();
    const home = await (await handleRequest(new Request("http://localhost/"), {}, store)).text();
    const m = /treat this as (\d+) weekends, not (\d+) tests/.exec(home);
    expect(m).not.toBeNull();
    const [, weekends, readings] = m!;
    // Until 7 Dec /methodology said "152 ... 18 shared weekends" whatever the data held.
    const meth = await (await handleRequest(new Request("http://localhost/methodology"), {}, store)).text();
    expect(meth).toContain(`${readings} stock-weekend readings span <strong>${weekends} shared weekends</strong>`);
    expect(meth).not.toContain("18 shared weekends</strong> — not 152");
    const night = await (await handleRequest(new Request("http://localhost/overnight"), {}, store)).text();
    expect(night).toContain(`weekday nights vs ${weekends} weekends)`);
  });

  it("shows the live implied open during a weekend and the last scored call between weekends", async () => {
    const store = await seedTslaStore();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      // Saturday: the weekend window is open, so the card is the live implied open.
      vi.setSystemTime(new Date("2026-12-05T18:00:00Z"));
      const sat = await (await handleRequest(new Request("http://localhost/embed/TSLAx"), {}, store)).text();
      expect(sat).toContain('TSLAx implied <span class="wt-long">Monday </span>open');

      // Tuesday: no weekend to call. On 7 Dec the card read 0.00% (token vs its own last candle).
      vi.setSystemTime(new Date("2026-12-08T18:00:00Z"));
      const tue = await (await handleRequest(new Request("http://localhost/embed/TSLAx"), {}, store)).text();
      expect(tue).toContain('TSLAx <span class="wt-long">last </span>Monday call');
      expect(tue).toMatch(/Mon \d+ \w{3}: Solana at 04:00 ET · opened [+-]\d+\.\d{2}%/);
      expect(tue).not.toContain('<span class="wt-gap">0.00%</span>');
    } finally {
      vi.useRealTimers();
    }
  });

  it("formats Monday X thread ready to post tagging @coingecko_api and @superteam", async () => {
    const store = await seedTslaStore();
    const note = await generateAndStoreMondayNote({ store, windowId: "2026-11-27_to_2026-11-30" });
    expect(note.xThread.length).toBe(3);
    expect(note.xThread[2]).toContain("@coingecko_api");
    expect(note.xThread[2]).toContain("@superteam");

    const noteRes = await handleRequest(new Request("http://localhost/notes/2026-11-27_to_2026-11-30"), {}, store);
    const html = await noteRes.text();
    expect(html).toContain("Thread Draft (ready to post)");
  });
});
