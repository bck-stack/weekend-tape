import { CoinGeckoClient, type CoinGeckoMode } from "./coingecko/client.js";
import { NYSE_CALENDAR_SOURCE_URL } from "./market/calendar.js";
import { YahooFinanceClient } from "./market/yahoo.js";
import { DEFAULT_PREOPEN_HOURS, summarizeTokenAccuracy } from "./metrics/engine.js";
import {
  generateAndStoreMondayNote,
  renderMondayShareCardSvg,
} from "./notes/mondayNote.js";
import { createTapeStore, type TapeStore } from "./storage/tapeStore.js";
import { buildLiveTapeSnapshot, syncUniverseHistory } from "./sync/backfill.js";
import { getTokenBySymbol, getTokensForUnderlying, TOKEN_UNIVERSE } from "./universe/tokens.js";
import { renderDashboardPage, renderLiveTapePage } from "./web/dashboard.js";
import { renderPageShell } from "./web/layout.js";
import { renderNotesArchivePage, renderSingleNotePage } from "./web/notesPage.js";
import { renderStockDetailPage } from "./web/stockPage.js";

export interface Env {
  TAPE_DB?: D1Database;
  COINGECKO_API_KEY?: string;
  COINGECKO_API_MODE?: string;
  STOCK_DATA_PROVIDER?: string;
  WEEKEND_WINDOW_HOURS?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL?: string;
}

export function buildClients(env: Env): {
  coingecko: CoinGeckoClient;
  yahoo: YahooFinanceClient;
  preOpenHours: number;
} {
  const mode = (env.COINGECKO_API_MODE as CoinGeckoMode) || (env.COINGECKO_API_KEY ? "pro" : "public");
  const preOpenHours = Number(env.WEEKEND_WINDOW_HOURS || DEFAULT_PREOPEN_HOURS) || DEFAULT_PREOPEN_HOURS;
  return {
    coingecko: new CoinGeckoClient({ mode, apiKey: env.COINGECKO_API_KEY }),
    yahoo: new YahooFinanceClient(),
    preOpenHours,
  };
}

export async function runScheduledSync(env: Env, full = false) {
  const store = createTapeStore(env.TAPE_DB);
  const { coingecko, yahoo, preOpenHours } = buildClients(env);
  const run = await syncUniverseHistory({
    store,
    coingecko,
    yahoo,
    full,
    preOpenHours,
  });
  try {
    await generateAndStoreMondayNote({
      store,
      openRouterApiKey: env.OPENROUTER_API_KEY,
      openRouterModel: env.OPENROUTER_MODEL,
    });
  } catch {
    // No completed windows available yet; skip auto-note cleanly
  }
  return run;
}

async function loadLeaderboardData(store: TapeStore) {
  const storedTokens = await store.listTokens();
  const tokenMap = new Map(storedTokens.map((t) => [t.symbol, t]));
  const allGaps = await store.listWeekendGaps();
  const summaries = TOKEN_UNIVERSE.map((spec) => {
    const obs = allGaps.filter((g) => g.symbol === spec.symbol);
    const liq = tokenMap.get(spec.symbol)?.liquidityUsd ?? spec.observedLiquidityUsd;
    return {
      ...summarizeTokenAccuracy(obs, {
        symbol: spec.symbol,
        underlying: spec.underlying,
        issuer: spec.issuer,
        latestLiquidityUsd: liq,
      }),
      spec,
    };
  });
  return { summaries, allGaps };
}

function renderMethodologySummaryPage(): string {
  return renderPageShell({
    title: "Methodology",
    activeNav: "methodology",
    bodyHtml: `
      <h1>Methodology &amp; Lookahead Safeguards</h1>
      <p class="lead">Every figure reported by Weekend Tape obeys strict temporal ordering and zero-baseline benchmarking.</p>
      <div class="card" style="margin-bottom:16px;">
        <h3>1. Weekend Window &amp; Calendar</h3>
        <p>US equity hours follow NYSE Regular Trading Hours (<code>09:30–16:00 ET</code>), including 2025–2026 federal holidays and <code>13:00 ET</code> half-days (<a href="${NYSE_CALENDAR_SOURCE_URL}" target="_blank" rel="noopener">NYSE official schedule</a>). Each weekend window starts at Friday close and ends at the next US regular market open.</p>
      </div>
      <div class="card" style="margin-bottom:16px;">
        <h3>2. Zero-Lookahead Hourly Candle Boundary</h3>
        <p>CoinGecko hourly OHLCV bars <code>[ts, ts + 3600)</code> are only included in the pre-open VWAP calculation when <code>ts + 3600 &lt;= marketOpenUtc</code>. This excludes the <code>09:00–10:00 ET</code> bar that overlaps the opening bell and opening auction arbitrage volume.</p>
      </div>
      <div class="card" style="margin-bottom:16px;">
        <h3>3. Friday-Basis Removal &amp; Zero-Gap Baseline</h3>
        <p>We subtract Friday's token-to-equity basis multiplicatively: <code>ImpliedOpen = PreOpen4hVWAP / (TokenFriClose / StockFriClose)</code>. Every model MAE is paired directly against the naive <strong>0% gap baseline MAE</strong> (<code>mean(|actualGap|)</code>) and Pearson correlation <code>r</code>, with an explicit warning below 4 completed weekends.</p>
      </div>
    `,
  });
}

export async function handleRequest(
  request: Request,
  env: Env,
  overrideStore?: TapeStore
): Promise<Response> {
  const url = new URL(request.url);
  const store = overrideStore ?? createTapeStore(env.TAPE_DB);

  if (url.pathname === "/api/health") {
    const runs = await store.listSyncRuns(1);
    const tokens = await store.listTokens();
    return Response.json({
      ok: true,
      service: "weekend-tape",
      mode: env.COINGECKO_API_MODE || (env.COINGECKO_API_KEY ? "pro" : "public"),
      tokensTracked: tokens.length || TOKEN_UNIVERSE.length,
      lastSync: runs[0] ?? null,
    });
  }

  if (url.pathname === "/api/sync" && request.method === "POST") {
    const full = url.searchParams.get("full") === "1";
    const run = await runScheduledSync(env, full);
    return Response.json({ ok: true, run });
  }

  if (url.pathname === "/api/live") {
    const live = await buildLiveTapeSnapshot(store);
    return Response.json(live);
  }

  if (url.pathname === "/api/leaderboard") {
    const { summaries } = await loadLeaderboardData(store);
    return Response.json({
      ok: true,
      summaries: summaries.map(({ spec, ...rest }) => ({
        ...rest,
        tier: spec.tier,
        poolAddress: spec.poolAddress,
      })),
    });
  }

  if (url.pathname === "/api/gaps") {
    const symbol = url.searchParams.get("symbol") ?? undefined;
    const underlying = url.searchParams.get("underlying") ?? undefined;
    const gaps = await store.listWeekendGaps({ symbol, underlying });
    return Response.json({ ok: true, count: gaps.length, gaps });
  }

  if (url.pathname.startsWith("/api/gaps/")) {
    const sym = decodeURIComponent(url.pathname.slice("/api/gaps/".length));
    const spec = getTokenBySymbol(sym);
    if (!spec) {
      return Response.json({ ok: false, error: `Unknown token: ${sym}` }, { status: 404 });
    }
    const gaps = await store.listWeekendGaps({ symbol: spec.symbol });
    return Response.json({ ok: true, token: spec, count: gaps.length, gaps });
  }

  if (url.pathname === "/") {
    const [{ summaries, allGaps }, live, runs] = await Promise.all([
      loadLeaderboardData(store),
      buildLiveTapeSnapshot(store),
      store.listSyncRuns(1),
    ]);
    return new Response(
      renderDashboardPage({
        summaries,
        observations: allGaps,
        live,
        lastSync: runs[0] ?? null,
      }),
      { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }
    );
  }

  if (url.pathname === "/live") {
    const live = await buildLiveTapeSnapshot(store);
    return new Response(renderLiveTapePage(live), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  if (url.pathname.startsWith("/stocks/")) {
    const sym = decodeURIComponent(url.pathname.slice("/stocks/".length));
    const spec = getTokenBySymbol(sym);
    if (!spec) {
      return new Response("Stock token not found", { status: 404 });
    }
    const { summaries, allGaps } = await loadLeaderboardData(store);
    const currentSummary = summaries.find((s) => s.symbol === spec.symbol)!;
    const tokenObs = allGaps.filter((g) => g.symbol === spec.symbol);
    const siblings = getTokensForUnderlying(spec.underlying).filter((t) => t.symbol !== spec.symbol);
    const siblingSummary =
      siblings.length > 0 ? summaries.find((s) => s.symbol === siblings[0].symbol) : undefined;

    const html = renderStockDetailPage({
      spec,
      summary: currentSummary,
      observations: tokenObs,
      sibling: siblingSummary ? { spec: siblingSummary.spec, summary: siblingSummary } : null,
    });
    return new Response(html, {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  if (url.pathname === "/api/notes") {
    const notes = await store.listMondayNotes();
    return Response.json({ ok: true, count: notes.length, notes });
  }

  if (url.pathname === "/api/notes/generate" && request.method === "POST") {
    const windowId = url.searchParams.get("window") ?? undefined;
    try {
      const note = await generateAndStoreMondayNote({
        store,
        windowId,
        openRouterApiKey: env.OPENROUTER_API_KEY,
        openRouterModel: env.OPENROUTER_MODEL,
      });
      return Response.json({ ok: true, note });
    } catch (err) {
      return Response.json(
        { ok: false, error: err instanceof Error ? err.message : String(err) },
        { status: 400 }
      );
    }
  }

  if (url.pathname === "/notes") {
    const [notes, gaps] = await Promise.all([
      store.listMondayNotes(),
      store.listWeekendGaps({ status: "complete" }),
    ]);
    const windowIds = [...new Set(gaps.map((g) => g.windowId))];
    return new Response(renderNotesArchivePage({ notes, availableWindowIds: windowIds }), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  if (url.pathname.startsWith("/notes/") && url.pathname.endsWith("/card.svg")) {
    const rawId = url.pathname.slice("/notes/".length, -"/card.svg".length);
    const id = decodeURIComponent(rawId);
    let note = await store.getMondayNote(id);
    if (!note) {
      try {
        note = await generateAndStoreMondayNote({
          store,
          windowId: id,
          openRouterApiKey: env.OPENROUTER_API_KEY,
          openRouterModel: env.OPENROUTER_MODEL,
        });
      } catch {
        return new Response("Share card not found", { status: 404 });
      }
    }
    return new Response(renderMondayShareCardSvg(note), {
      status: 200,
      headers: { "content-type": "image/svg+xml; charset=utf-8" },
    });
  }

  if (url.pathname.startsWith("/notes/")) {
    const id = decodeURIComponent(url.pathname.slice("/notes/".length));
    let note = await store.getMondayNote(id);
    if (!note) {
      try {
        note = await generateAndStoreMondayNote({
          store,
          windowId: id,
          openRouterApiKey: env.OPENROUTER_API_KEY,
          openRouterModel: env.OPENROUTER_MODEL,
        });
      } catch {
        return new Response("Monday note not found", { status: 404 });
      }
    }
    return new Response(renderSingleNotePage(note), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  if (url.pathname === "/methodology") {
    return new Response(renderMethodologySummaryPage(), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  return new Response("Not found", { status: 404 });
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
  async scheduled(_controller: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
    await runScheduledSync(env, false);
  },
};
