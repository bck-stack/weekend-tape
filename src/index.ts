import * as Sentry from "@sentry/cloudflare";
import { CoinGeckoClient, type CoinGeckoMode } from "./coingecko/client.js";
import { NYSE_CALENDAR_SOURCE_URL } from "./market/calendar.js";
import { YahooFinanceClient } from "./market/yahoo.js";
import { getAnalyzedNewsEvents } from "./metrics/events.js";
import {
  CHECKPOINT_IDS,
  DEFAULT_PREOPEN_HOURS,
  summarizeAllCheckpoints,
  summarizeTokenAccuracy,
  type CheckpointId,
} from "./metrics/engine.js";
import { computeOvernightStudyFromStore } from "./metrics/overnight.js";
import { renderSvgToPng } from "./notes/cardPng.js";
import {
  generateAndStoreMondayNote,
  renderMondayShareCardSvg,
} from "./notes/mondayNote.js";
import { createTapeStore, type TapeStore } from "./storage/tapeStore.js";
import { buildLiveTapeSnapshot, syncUniverseHistory } from "./sync/backfill.js";
import { getTokenBySymbol, getTokensForUnderlying, TOKEN_UNIVERSE } from "./universe/tokens.js";
import { renderDashboardPage, renderLiveTapePage } from "./web/dashboard.js";
import { renderEmbedCardHtml, renderEmbedScriptJs } from "./web/embed.js";
import { renderEventsStudyPage } from "./web/eventsPage.js";
import { FAVICON_SVG, renderNotFoundPage, renderPageShell } from "./web/layout.js";
import { renderNotesArchivePage, renderSingleNotePage } from "./web/notesPage.js";
import { renderOvernightPage } from "./web/overnightPage.js";
import { renderStockDetailPage } from "./web/stockPage.js";
import { captureError, reportResponse, sentryOptions } from "./observability.js";

export interface Env {
  SENTRY_DSN?: string;
  SENTRY_ENVIRONMENT?: string;
  TAPE_DB?: D1Database;
  COINGECKO_API_KEY?: string;
  COINGECKO_API_MODE?: string;
  STOCK_DATA_PROVIDER?: string;
  WEEKEND_WINDOW_HOURS?: string;
  ADMIN_TOKEN?: string;
}

const DEFAULT_LEADERBOARD_CHECKPOINT: CheckpointId = "mon_pre_market";

function parseCheckpointParam(raw: string | null): CheckpointId {
  if (raw && (CHECKPOINT_IDS as string[]).includes(raw)) {
    return raw as CheckpointId;
  }
  return DEFAULT_LEADERBOARD_CHECKPOINT;
}

function isAuthorizedAdmin(request: Request, env: Env): boolean {
  const expected = env.ADMIN_TOKEN?.trim();
  if (!expected) return false;
  const provided = request.headers.get("x-admin-token")?.trim() ?? "";
  return provided.length > 0 && provided === expected;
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
    await generateAndStoreMondayNote({ store });
  } catch (caught) {
    captureError(caught, "index.ts:80", "warning");
    // No completed windows available yet; skip auto-note cleanly
  }
  return run;
}

async function loadLeaderboardData(store: TapeStore, checkpoint: CheckpointId) {
  const storedTokens = await store.listTokens();
  const tokenMap = new Map(storedTokens.map((t) => [t.symbol, t]));
  const allGaps = await store.listWeekendGaps();
  const cpGaps = allGaps.filter((g) => g.checkpoint === checkpoint && g.preOpenVolumeUsd > 0);
  const summaries = TOKEN_UNIVERSE.map((spec) => {
    const obs = cpGaps.filter((g) => g.symbol === spec.symbol);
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
  const checkpointSummaries = summarizeAllCheckpoints(allGaps, { issuers: ["xStocks"] });
  return { summaries, checkpointSummaries, cpGaps, allGaps };
}

function renderMethodologySummaryPage(): string {
  return renderPageShell({
    title: "Methodology",
    activeNav: "methodology",
    bodyHtml: `
      <h1>Methodology &amp; When Solana Knew</h1>
      <p class="lead">Weekend Tape tests how accurately 24/7 Solana tokenized stocks reflect upcoming Monday Wall Street gaps before any US market or equity futures reopen.</p>
      <div class="card" style="margin-bottom:16px;">
        <h3>1. Four Checkpoints Along the Weekend</h3>
        <p>US pre-market equity trading begins at <code>04:00 ET</code> Monday and CME equity index futures reopen at <code>18:00 ET</code> Sunday. Evaluating only <code>09:30 ET</code> Monday open would mix weekend discovery with pre-market price copying. We measure 4h volume-weighted average prices ending strictly at <strong>Fri 20:00 ET</strong>, <strong>Sun 18:00 ET</strong>, <strong>Mon 04:00 ET</strong>, and <strong>Mon 09:30 ET</strong>.</p>
      </div>
      <div class="card" style="margin-bottom:16px;">
        <h3>2. Zero-Lookahead Hourly Candle Rule &amp; Friday Basis Removal</h3>
        <p>Every CoinGecko hourly candle <code>[ts, ts + 3600)</code> is only included if <code>ts + 3600 &lt;= checkpointUtc</code>. Friday's closing token-to-stock basis is divided out so static premiums do not count as directional weekend moves.</p>
      </div>
      <div class="card" style="margin-bottom:16px;">
        <h3>3. Clustering &amp; Confidence Intervals</h3>
        <p>Because US equities move together on macro weekends, 152 stock-weekend readings span <strong>18 shared weekends</strong> — not 152 independent bets. Summary proportions display 95% Wilson confidence intervals alongside distinct weekend counts. Official calendar: <a href="${NYSE_CALENDAR_SOURCE_URL}" target="_blank" rel="noopener">NYSE hours &amp; holidays</a>.</p>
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
    if (!isAuthorizedAdmin(request, env)) {
      return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }
    const full = url.searchParams.get("full") === "1";
    const run = await runScheduledSync(env, full);
    return Response.json({ ok: true, run });
  }

  if (url.pathname === "/api/live") {
    const live = await buildLiveTapeSnapshot(store);
    return Response.json(live);
  }

  if (url.pathname === "/api/leaderboard") {
    const cp = parseCheckpointParam(url.searchParams.get("checkpoint"));
    const { summaries, checkpointSummaries } = await loadLeaderboardData(store, cp);
    return Response.json({
      ok: true,
      checkpoint: cp,
      checkpointSummaries,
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
    const cpParam = url.searchParams.get("checkpoint");
    const checkpoint = cpParam ? parseCheckpointParam(cpParam) : undefined;
    const gaps = await store.listWeekendGaps({ symbol, underlying, checkpoint });
    return Response.json({ ok: true, count: gaps.length, gaps });
  }

  if (url.pathname.startsWith("/api/gaps/")) {
    const sym = decodeURIComponent(url.pathname.slice("/api/gaps/".length));
    const spec = getTokenBySymbol(sym);
    if (!spec) {
      return Response.json({ ok: false, error: `Unknown token: ${sym}` }, { status: 404 });
    }
    const cpParam = url.searchParams.get("checkpoint");
    const checkpoint = cpParam ? parseCheckpointParam(cpParam) : undefined;
    const gaps = await store.listWeekendGaps({ symbol: spec.symbol, checkpoint });
    return Response.json({ ok: true, token: spec, count: gaps.length, gaps });
  }

  if (url.pathname === "/") {
    const cp = parseCheckpointParam(url.searchParams.get("checkpoint"));
    const [{ summaries, checkpointSummaries, cpGaps }, live, runs, notes] = await Promise.all([
      loadLeaderboardData(store, cp),
      buildLiveTapeSnapshot(store),
      store.listSyncRuns(1),
      store.listMondayNotes(),
    ]);
    return new Response(
      renderDashboardPage({
        activeCheckpoint: cp,
        checkpointSummaries,
        summaries,
        observations: cpGaps,
        live,
        lastSync: runs[0] ?? null,
        latestNoteWindowId: notes[0]?.windowId ?? live.lastCompletedWindowId ?? null,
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
      return notFound("Unknown stock token", `No tracked tokenized stock is called "${sym.slice(0, 40)}". The leaderboard lists every token Weekend Tape follows.`);
    }
    const cp = parseCheckpointParam(url.searchParams.get("checkpoint"));
    const { summaries, allGaps } = await loadLeaderboardData(store, cp);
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
    if (!isAuthorizedAdmin(request, env)) {
      return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }
    const windowId = url.searchParams.get("window") ?? undefined;
    try {
      const note = await generateAndStoreMondayNote({ store, windowId });
      return Response.json({ ok: true, note });
    } catch (err) {
      captureError(err, "index.ts:270", "warning");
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

  if (url.pathname.startsWith("/notes/") && url.pathname.endsWith("/card.png")) {
    const rawId = url.pathname.slice("/notes/".length, -"/card.png".length);
    const id = decodeURIComponent(rawId);
    let note = await store.getMondayNote(id);
    if (!note) {
      try {
        note = await generateAndStoreMondayNote({ store, windowId: id });
      } catch (caught) {
        captureError(caught, "index.ts:297", "warning");
        return new Response("Share card not found", { status: 404 });
      }
    }
    const pngBytes = await renderSvgToPng(renderMondayShareCardSvg(note));
    return new Response(Buffer.from(pngBytes), {
      status: 200,
      headers: {
        "content-type": "image/png",
        "cache-control": "public, max-age=3600",
      },
    });
  }

  if (url.pathname.startsWith("/notes/") && url.pathname.endsWith("/card.svg")) {
    const rawId = url.pathname.slice("/notes/".length, -"/card.svg".length);
    const id = decodeURIComponent(rawId);
    let note = await store.getMondayNote(id);
    if (!note) {
      try {
        note = await generateAndStoreMondayNote({ store, windowId: id });
      } catch (caught) {
        captureError(caught, "index.ts:318", "warning");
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
        note = await generateAndStoreMondayNote({ store, windowId: id });
      } catch (caught) {
        captureError(caught, "index.ts:334", "warning");
        return notFound("Monday note not found", "There is no completed weekend window with that ID. The notes archive lists every published note.");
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

  if (url.pathname === "/overnight") {
    const preOpenHours = Number(env.WEEKEND_WINDOW_HOURS || DEFAULT_PREOPEN_HOURS) || DEFAULT_PREOPEN_HOURS;
    const study = await computeOvernightStudyFromStore(store, { preOpenHours });
    return new Response(renderOvernightPage(study), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  if (url.pathname === "/api/overnight") {
    const preOpenHours = Number(env.WEEKEND_WINDOW_HOURS || DEFAULT_PREOPEN_HOURS) || DEFAULT_PREOPEN_HOURS;
    const study = await computeOvernightStudyFromStore(store, { preOpenHours });
    return Response.json({ ok: true, ...study });
  }

  if (url.pathname === "/events") {
    const events = getAnalyzedNewsEvents();
    return new Response(renderEventsStudyPage(events), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  if (url.pathname === "/api/events") {
    const events = getAnalyzedNewsEvents();
    return Response.json({ ok: true, count: events.length, events });
  }

  if (url.pathname === "/widget.js") {
    return new Response(renderEmbedScriptJs(), {
      status: 200,
      headers: {
        "content-type": "application/javascript; charset=utf-8",
        "access-control-allow-origin": "*",
        "cache-control": "public, max-age=300",
      },
    });
  }

  if (url.pathname === "/embed" || url.pathname.startsWith("/embed/")) {
    const symParam =
      url.pathname === "/embed"
        ? (url.searchParams.get("symbol") ?? "TSLAx")
        : decodeURIComponent(url.pathname.slice("/embed/".length));
    const spec = getTokenBySymbol(symParam);
    if (!spec) {
      return new Response("Unknown token symbol", { status: 404 });
    }
    const theme = url.searchParams.get("theme") === "dark" ? "dark" : "light";
    const live = await buildLiveTapeSnapshot(store);
    const liveRow = live.rows.find((r) => r.symbol === spec.symbol) ?? null;
    const latestGap =
      live.lastCompletedObservations.find(
        (g) => g.symbol === spec.symbol && g.checkpoint === "mon_pre_market"
      ) ?? null;
    const reliableRow = liveRow?.priceReliable ? liveRow : null;
    return new Response(
      renderEmbedCardHtml({
        row: reliableRow,
        symbol: spec.symbol,
        headlineGapPct: reliableRow?.liveImpliedGapPct ?? (liveRow ? null : latestGap?.impliedGapPct ?? null),
        headlineClose: liveRow?.lastStockClose ?? latestGap?.stockClosePrice ?? null,
        headlineTokenPrice: reliableRow?.tokenPriceUsd ?? (liveRow ? null : latestGap?.preOpenVwap ?? null),
        theme,
        baseOrigin: url.origin,
      }),
      {
        status: 200,
        headers: {
          "content-type": "text/html; charset=utf-8",
          "access-control-allow-origin": "*",
        },
      }
    );
  }

  if (request.method === "GET" && url.pathname === "/favicon.ico") {
    return new Response(FAVICON_SVG, {
      status: 200,
      headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" },
    });
  }

  if (request.method === "GET" && url.pathname === "/robots.txt") {
    return new Response("User-agent: *\nAllow: /\n", { status: 200, headers: { "content-type": "text/plain; charset=utf-8" } });
  }

  return notFound("Page not found", "This page does not exist.", { unmatched: true });
}

/** HTML 404. `unmatched` marks paths no route knows, so error reporting groups them into one issue. */
function notFound(title: string, message: string, opts: { unmatched?: boolean } = {}): Response {
  const headers: Record<string, string> = { "content-type": "text/html; charset=utf-8" };
  if (opts.unmatched) headers["X-Route"] = "unmatched";
  return new Response(renderNotFoundPage(title, message), { status: 404, headers });
}

export default Sentry.withSentry((env: Env) => sentryOptions(env, "weekend-tape@0.1.0"), {
  async fetch(request: Request, env: Env): Promise<Response> {
    return reportResponse(request, await handleRequest(request, env));
  },
  async scheduled(_controller: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
    await runScheduledSync(env, false);
  },
} satisfies ExportedHandler<Env>);
