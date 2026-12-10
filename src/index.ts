import type { OhlcvCandle } from "./coingecko/client.js";
import { computeHourlyCurve, type HourlyCurve } from "./metrics/hourlyCurve.js";
import { renderMondayBoardPage, scoreLastMonday, weekendPath, type SealView, type WeekendPathPoint } from "./web/mondayBoard.js";
import { createSealStore, explorerUrl, sealDueCheckpoints, type StoredSeal } from "./seal/weekendSeal.js";
import * as Sentry from "@sentry/cloudflare";
import { CoinGeckoClient, type CoinGeckoMode } from "./coingecko/client.js";
import { NYSE_CALENDAR_SOURCE_URL } from "./market/calendar.js";
import { YahooFinanceClient } from "./market/yahoo.js";
import { getAnalyzedNewsEvents } from "./metrics/events.js";
import {
  CHECKPOINT_IDS,
  DEFAULT_PREOPEN_HOURS,
  isBasisPlausible,
  summarizeAllCheckpoints,
  summarizeTokenAccuracy,
  type CheckpointId,
} from "./metrics/engine.js";
import { computeOvernightStudyFromStore } from "./metrics/overnight.js";
import { renderSvgToPng } from "./notes/cardPng.js";
import { renderWidgetPage } from "./web/widgetPage.js";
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
  /** 64-byte Solana secret key (base58 or JSON array) that pays for the pre-open Memo seals. */
  SEAL_SECRET_KEY?: string;
  /** Solana RPC for the seals; devnet unless set. */
  SEAL_RPC_URL?: string;
}

const DEFAULT_LEADERBOARD_CHECKPOINT: CheckpointId = "mon_pre_market";

function sealView(r: StoredSeal, origin: string): SealView {
  let readings = 0;
  let mondayOpenUtc = r.checkpointUtc;
  let checkpointLabel: string = r.checkpoint;
  try {
    const p = JSON.parse(r.payload) as { readings?: unknown[]; window?: { mondayOpenUtc?: string }; checkpointLabel?: string };
    readings = p.readings?.length ?? 0;
    mondayOpenUtc = p.window?.mondayOpenUtc ?? mondayOpenUtc;
    checkpointLabel = p.checkpointLabel ?? checkpointLabel;
  } catch {
    // a stored payload is always valid JSON; keep the defaults if not
  }
  return {
    windowId: r.windowId,
    checkpointLabel,
    checkpointUtc: r.checkpointUtc,
    sealedAt: r.sealedAt,
    mondayOpenUtc,
    signature: r.signature,
    explorerUrl: explorerUrl(r.signature, r.network),
    sha256: r.sha256,
    payloadUrl: `${origin}/api/seals/${r.windowId}/${r.checkpoint}.json`,
    readings,
  };
}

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

/** The refresh runs every 15 minutes; a longer silence means the external timer stopped or failed.
 * Not exported: the Workers runtime treats every named export of the entry module as an entrypoint. */
const REFRESH_GAP_ALERT_MINUTES = 45;

/** Minutes since the previous sync finished when that is longer than the alert limit, else null. */
export async function checkRefreshGap(store: Pick<TapeStore, "listSyncRuns">, nowMs = Date.now()): Promise<number | null> {
  try {
    const previous = (await store.listSyncRuns(1))[0];
    const gapMinutes = previous ? (nowMs - Date.parse(previous.finishedAt)) / 60_000 : null;
    if (gapMinutes === null || !(gapMinutes > REFRESH_GAP_ALERT_MINUTES)) return null;
    captureError(
      new Error(`Data refresh gap: the previous sync finished ${Math.round(gapMinutes)} minutes ago (expected every 15)`),
      "index.ts:refresh-gap",
      "error"
    );
    return Math.round(gapMinutes);
  } catch (caught) {
    captureError(caught, "index.ts:refresh-gap-read", "warning");
    return null;
  }
}

export async function runScheduledSync(env: Env, full = false, symbols: string[] = []) {
  const store = createTapeStore(env.TAPE_DB);
  await checkRefreshGap(store);
  const { coingecko, yahoo, preOpenHours } = buildClients(env);
  // A full rebuild of every pool's whole history does not fit one 60 s request, so it can be
  // run one token at a time (?symbol=AAPLx).
  const tokens = symbols.length > 0 ? TOKEN_UNIVERSE.filter((t) => symbols.includes(t.symbol)) : undefined;
  const run = await syncUniverseHistory({
    store,
    coingecko,
    yahoo,
    full,
    preOpenHours,
    ...(tokens ? { tokens } : {}),
  });
  if (full) await clearComputedCache(env.TAPE_DB);
  try {
    await sealDueCheckpoints({
      store,
      seals: createSealStore(env.TAPE_DB),
      secretKey: env.SEAL_SECRET_KEY,
      rpcUrl: env.SEAL_RPC_URL,
      preOpenHours,
    });
  } catch (caught) {
    captureError(caught, "index.ts:seal", "error");
  }
  try {
    await generateAndStoreMondayNote({ store });
  } catch (caught) {
    captureError(caught, "index.ts:80", "warning");
    // No completed windows available yet; skip auto-note cleanly
  }
  return run;
}

const LEADERBOARD_CACHE_SECONDS = 30 * 60;
const OVERNIGHT_CACHE_SECONDS = 3 * 60 * 60;

/**
 * Returns a recently computed result from D1 when one exists, otherwise computes and stores it.
 * The leaderboard and the overnight study read six months of rows; caching them keeps page views
 * well inside the Workers CPU budget. Any cache failure falls back to computing the result.
 */
export async function cachedResult<T>(
  db: D1Database | undefined,
  key: string,
  ttlSeconds: number,
  compute: () => Promise<T>,
  nowMs = Date.now()
): Promise<T> {
  if (!db) return compute();
  try {
    const row = await db
      .prepare(`SELECT body, created_at FROM computed_cache WHERE key = ?1`)
      .bind(key)
      .first<{ body: string; created_at: number }>();
    if (row && nowMs - Number(row.created_at) < ttlSeconds * 1000) {
      return JSON.parse(row.body) as T;
    }
  } catch (caught) {
    captureError(caught, "index.ts:cachedResult:read", "warning");
  }
  const value = await compute();
  try {
    await db
      .prepare(`INSERT OR REPLACE INTO computed_cache (key, body, created_at) VALUES (?1, ?2, ?3)`)
      .bind(key, JSON.stringify(value), nowMs)
      .run();
  } catch (caught) {
    captureError(caught, "index.ts:cachedResult:write", "warning");
  }
  return value;
}

async function clearComputedCache(db: D1Database | undefined): Promise<void> {
  if (!db) return;
  try {
    await db.prepare(`DELETE FROM computed_cache`).run();
  } catch (caught) {
    captureError(caught, "index.ts:clearComputedCache", "warning");
  }
}

async function loadLeaderboardSummary(env: Env, store: TapeStore, checkpoint: CheckpointId) {
  return cachedResult(env.TAPE_DB, `leaderboard:v1:${checkpoint}`, LEADERBOARD_CACHE_SECONDS, async () => {
    const { summaries, checkpointSummaries, cpGaps } = await loadLeaderboardData(store, checkpoint);
    return { summaries, checkpointSummaries, cpGaps };
  });
}

/** Mon 04:00 ET readings and distinct weekends, from the same cached summary the home page uses. */
async function loadWeekendCounts(env: Env, store: TapeStore): Promise<{ readings: number; weekends: number } | null> {
  const { checkpointSummaries } = await loadLeaderboardSummary(env, store, "mon_pre_market");
  const mon = checkpointSummaries.find((c) => c.checkpoint === "mon_pre_market");
  return mon ? { readings: mon.pairCount, weekends: mon.distinctWeekends } : null;
}

const LIVE_CACHE_SECONDS = 5 * 60;
const CARD_CACHE_SECONDS = 30 * 24 * 60 * 60;

/** The live table changes only when the 15-minute sync lands, so a five-minute copy is enough. */
async function loadLiveSnapshot(env: Env, store: TapeStore) {
  return cachedResult(env.TAPE_DB, "live:v1", LIVE_CACHE_SECONDS, () => buildLiveTapeSnapshot(store));
}

async function loadOvernightStudy(env: Env, store: TapeStore) {
  const preOpenHours = Number(env.WEEKEND_WINDOW_HOURS || DEFAULT_PREOPEN_HOURS) || DEFAULT_PREOPEN_HOURS;
  return cachedResult(env.TAPE_DB, `overnight:v1:h${preOpenHours}`, OVERNIGHT_CACHE_SECONDS, () =>
    computeOvernightStudyFromStore(store, { preOpenHours })
  );
}

const CURVE_CACHE_SECONDS = 6 * 60 * 60;

/**
 * Hour-by-hour miss curve. It reads every stored hourly candle of the xStocks pools, so it is
 * cached for six hours (the result changes only when a weekend is graded on Monday).
 */
async function loadHourlyCurve(env: Env, store: TapeStore): Promise<HourlyCurve> {
  return cachedResult(env.TAPE_DB, "curve:v3", CURVE_CACHE_SECONDS, async () => {
    const gaps = await store.listWeekendGaps({ checkpoint: "mon_pre_open" });
    const symbols = [...new Set(gaps.filter((g) => g.issuer === "xStocks").map((g) => g.symbol))];
    const earliest = gaps.reduce((m, g) => Math.min(m, g.closeUtcMs), Number.POSITIVE_INFINITY);
    const since = Number.isFinite(earliest) ? Math.floor(earliest / 1000) - 7 * 86_400 : undefined;
    const candles = new Map<string, OhlcvCandle[]>();
    for (const sym of symbols) {
      const c = await store.getTokenOhlcv(sym, since);
      candles.set(sym, [...c].sort((a, b) => a.timestampSec - b.timestampSec));
    }
    return computeHourlyCurve(gaps, candles);
  });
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

/** counts: Mon 04:00 ET readings and the distinct weekends they span, as the home page reports them. */
function renderMethodologySummaryPage(counts: { readings: number; weekends: number } | null): string {
  // Until 7 Dec this sentence was written by hand ("152 ... 18 shared weekends") and fell behind
  // the live home page after the next weekend was scored.
  const clustering =
    counts && counts.readings > 0
      ? `${counts.readings} stock-weekend readings span <strong>${counts.weekends} shared weekends</strong> — not ${counts.readings} independent bets.`
      : `stock-weekend readings are counted by the <strong>shared weekends</strong> they span, not as independent bets.`;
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
        <p>Because US equities move together on macro weekends, ${clustering} Summary proportions display 95% Wilson confidence intervals alongside distinct weekend counts. Official calendar: <a href="${NYSE_CALENDAR_SOURCE_URL}" target="_blank" rel="noopener">NYSE hours &amp; holidays</a>.</p>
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
    const symbols = url.searchParams.getAll("symbol").filter((sym) => TOKEN_UNIVERSE.some((t) => t.symbol === sym));
    const run = await runScheduledSync(env, full, symbols);
    return Response.json({ ok: true, run });
  }

  if (url.pathname === "/api/seals") {
    const sealStore = createSealStore(env.TAPE_DB);
    const wid = url.searchParams.get("window");
    const rows = wid ? await sealStore.listForWindow(wid) : await sealStore.listRecent(30);
    return Response.json({ ok: true, seals: rows.map((r) => ({ ...sealView(r, url.origin), memo: r.memo, network: r.network })) });
  }

  const sealMatch = url.pathname.match(/^\/api\/seals\/([0-9-]+)\/([a-z_]+)\.json$/);
  if (sealMatch) {
    const row = await createSealStore(env.TAPE_DB).get(`${sealMatch[1]}:${sealMatch[2]}`);
    if (!row) return Response.json({ ok: false, error: "No seal for that weekend and checkpoint" }, { status: 404 });
    // Served byte for byte as hashed, so sha256(body) equals the hash in the Solana memo.
    return new Response(row.payload, {
      status: 200,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=300" },
    });
  }

  if (url.pathname === "/api/live") {
    const live = await loadLiveSnapshot(env, store);
    return Response.json(live);
  }

  if (url.pathname === "/api/curve") {
    return Response.json(await loadHourlyCurve(env, store), { headers: { "Cache-Control": "public, max-age=900" } });
  }

  if (url.pathname === "/api/leaderboard") {
    const cp = parseCheckpointParam(url.searchParams.get("checkpoint"));
    const { summaries, checkpointSummaries } = await loadLeaderboardSummary(env, store, cp);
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
      loadLeaderboardSummary(env, store, cp),
      loadLiveSnapshot(env, store),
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
        origin: url.origin,
        curve: await loadHourlyCurve(env, store).catch((caught) => {
          captureError(caught, "index.ts:curve", "warning");
          return null;
        }),
      }),
      { status: 200, headers: { "content-type": "text/html; charset=utf-8" } }
    );
  }

  if (url.pathname === "/live") {
    const live = await loadLiveSnapshot(env, store);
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
      origin: url.origin,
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
    return new Response(renderNotesArchivePage({ origin: url.origin, notes, availableWindowIds: windowIds }), {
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
    // Rasterising the card is the most CPU-heavy thing the Worker does, so each note's PNG is
    // rendered once and served from D1 afterwards (the key changes whenever the note is rewritten;
    // v2: gap values coloured by sign, 7 Dec).
    const cardNote = note;
    const pngBase64 = await cachedResult(
      env.TAPE_DB,
      `card:v2:${cardNote.windowId}:${cardNote.createdAt}`,
      CARD_CACHE_SECONDS,
      async () => Buffer.from(await renderSvgToPng(renderMondayShareCardSvg(cardNote))).toString("base64")
    );
    return new Response(Buffer.from(pngBase64, "base64"), {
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
    return new Response(renderSingleNotePage(note, url.origin), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  if (url.pathname === "/monday") {
    const live = await loadLiveSnapshot(env, store);
    const allGaps = await store.listWeekendGaps({ status: "complete" });
    const paths: Record<string, WeekendPathPoint[]> = {};
    for (const obs of scoreLastMonday(live)?.rows ?? []) {
      const candles = await store.getTokenOhlcv(obs.symbol, Math.floor(obs.closeUtcMs / 1000) - 3600);
      paths[obs.symbol] = weekendPath(candles, obs);
    }
    const sealStore = createSealStore(env.TAPE_DB);
    const scoredId = scoreLastMonday(live)?.windowId;
    const sealRows: StoredSeal[] = [];
    try {
      for (const wid of [live.window.id, scoredId]) {
        if (wid && !sealRows.some((r) => r.windowId === wid)) sealRows.push(...(await sealStore.listForWindow(wid)));
      }
    } catch (caught) {
      captureError(caught, "index.ts:seal-list", "warning");
    }
    const sealViews: SealView[] = sealRows.map((r) => sealView(r, url.origin));
    return new Response(renderMondayBoardPage(live, url.origin, Date.now(), allGaps, paths, sealViews), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  if (url.pathname === "/methodology") {
    return new Response(renderMethodologySummaryPage(await loadWeekendCounts(env, store)), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  if (url.pathname === "/overnight") {
    const study = await loadOvernightStudy(env, store);
    const weekendCounts = await loadWeekendCounts(env, store);
    return new Response(renderOvernightPage(study, weekendCounts?.weekends ?? null), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }

  if (url.pathname === "/api/overnight") {
    const study = await loadOvernightStudy(env, store);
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

  if (url.pathname === "/widget" || url.pathname === "/widget/") {
    return new Response(renderWidgetPage({ origin: url.origin }), {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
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
    const live = await loadLiveSnapshot(env, store);
    // Outside a weekend window there is no Monday to call: the live row then compares the token
    // with its own latest candle and reads 0.00% (seen on the widget demo, Mon 7 Dec). Between
    // weekends the card shows the last scored call instead, as the home page does.
    const weekendLive = live.mode === "weekend_live";
    const liveRow = weekendLive ? (live.rows.find((r) => r.symbol === spec.symbol) ?? null) : null;
    const latestGap =
      live.lastCompletedObservations.find(
        (g) =>
          g.symbol === spec.symbol &&
          g.checkpoint === "mon_pre_market" &&
          g.dataStatus === "complete" &&
          isBasisPlausible(g.fridayPremiumPct)
      ) ?? null;
    const reliableRow = liveRow?.priceReliable ? liveRow : null;
    return new Response(
      renderEmbedCardHtml({
        row: reliableRow,
        symbol: spec.symbol,
        headlineGapPct: reliableRow?.liveImpliedGapPct ?? (liveRow ? null : latestGap?.impliedGapPct ?? null),
        headlineClose: liveRow?.lastStockClose ?? latestGap?.stockClosePrice ?? null,
        headlineTokenPrice: reliableRow?.tokenPriceUsd ?? (liveRow ? null : latestGap?.preOpenVwap ?? null),
        lastCall:
          !weekendLive && latestGap
            ? { openDateEt: latestGap.openDateEt, actualGapPct: latestGap.actualGapPct }
            : null,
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

  if (
    (request.method === "GET" || request.method === "HEAD") &&
    (url.pathname === "/favicon.png" || url.pathname === "/apple-touch-icon.png")
  ) {
    const png = await renderSvgToPng(FAVICON_SVG, url.pathname === "/favicon.png" ? 64 : 180);
    return new Response(request.method === "HEAD" ? null : png, {
      status: 200,
      headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" },
    });
  }

  if ((request.method === "GET" || request.method === "HEAD") && url.pathname === "/favicon.ico") {
    return new Response(FAVICON_SVG, {
      status: 200,
      headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" },
    });
  }

  if ((request.method === "GET" || request.method === "HEAD") && url.pathname === "/robots.txt") {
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
