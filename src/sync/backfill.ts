import {
  selectDeepestStablecoinPool,
  type CoinGeckoClient,
  type OhlcvCandle,
} from "../coingecko/client.js";
import {
  addCalendarDays,
  buildWeekendWindows,
  formatUtcMsToEtDate,
  getActiveOrUpcomingWeekendWindow,
  type WeekendWindow,
} from "../market/calendar.js";
import type { EquityDailyBar, YahooFinanceClient } from "../market/yahoo.js";
import {
  assessPoolPriceTrust,
  CHECKPOINT_IDS,
  DEFAULT_PREOPEN_HOURS,
  evaluateWeekendWindows,
  isBasisPlausible,
  LOW_LIQUIDITY_USD_THRESHOLD,
  LOW_WEEKEND_VOLUME_USD_THRESHOLD,
  type WeekendGapObservation,
} from "../metrics/engine.js";
import {
  buildInitialTokenRecord,
  type StoredTokenRecord,
  type SyncRunRecord,
  type TapeStore,
} from "../storage/tapeStore.js";
import { TOKEN_UNIVERSE, type StockTokenSpec } from "../universe/tokens.js";
import { captureError } from "../observability.js";

export interface SyncUniverseOptions {
  store: TapeStore;
  coingecko: CoinGeckoClient;
  yahoo: YahooFinanceClient;
  tokens?: readonly StockTokenSpec[];
  full?: boolean;
  maxPagesPerToken?: number;
  preOpenHours?: number;
  nowMs?: number;
}

export interface LiveTokenTapeRow {
  symbol: string;
  underlying: string;
  issuer: string;
  tier: string;
  poolAddress: string;
  lastStockClose: number | null;
  tokenPriceUsd: number | null;
  fridayPremiumPct: number | null;
  liveImpliedOpen: number | null;
  liveImpliedGapPct: number | null;
  weekendVolumeUsd: number;
  liquidityUsd: number | null;
  lowLiquidityWarning: boolean;
  priceReliable: boolean;
  priceFlagReason: string | null;
  hourlySeries: Array<{ timestampSec: number; close: number; impliedGapPct: number | null }>;
}

export interface LiveTapeSnapshot {
  mode: "weekend_live" | "open_market";
  window: WeekendWindow;
  nowUtcIso: string;
  rows: LiveTokenTapeRow[];
  lastCompletedWindowId: string | null;
  lastCompletedObservations: WeekendGapObservation[];
}

const RECENT_WINDOW_LOOKBACK_MS = 16 * 86_400_000;
const LIVE_CANDLE_LOOKBACK_SEC = 8 * 86_400;

export async function syncUniverseHistory(opts: SyncUniverseOptions): Promise<SyncRunRecord> {
  const startedAt = new Date(opts.nowMs ?? Date.now()).toISOString();
  const tokens = opts.tokens ?? TOKEN_UNIVERSE;
  // A full sync pages back to the pool's first candle (20 pages x 1,000 hours reaches mid-2024;
  // the xStocks pools start between June 2025 and May 2026). Incremental runs need one page.
  const maxPages = opts.maxPagesPerToken ?? 20;
  const preOpenHours = opts.preOpenHours ?? DEFAULT_PREOPEN_HOURS;
  const todayEt = formatUtcMsToEtDate(opts.nowMs ?? Date.now());
  const errors: string[] = [];

  // Seed initial metadata so DB always reflects current universe even if an API call fails
  const existingMap = new Map((await opts.store.listTokens()).map((t) => [t.symbol, t]));
  for (const spec of tokens) {
    if (!existingMap.has(spec.symbol)) {
      await opts.store.upsertToken(buildInitialTokenRecord(spec));
    }
  }

  // 1. Fetch Yahoo Finance daily bars once per unique underlying
  const uniqueUnderlyings = [...new Set(tokens.map((t) => t.underlying))];
  const equityByUnderlying = new Map<string, EquityDailyBar[]>();

  for (const underlying of uniqueUnderlyings) {
    try {
      // A full sync rebuilds every weekend since the pools launched (June 2025); the 15-minute
      // refresh only needs recent bars.
      const bars = await opts.yahoo.getDailyHistory(underlying, opts.full ? "2y" : "3mo");
      await opts.store.upsertEquityBars(underlying, bars);
      equityByUnderlying.set(underlying, bars);
    } catch (err) {
      captureError(err, "sync/backfill.ts:96", "warning");
      errors.push(`yahoo:${underlying}: ${err instanceof Error ? err.message : String(err)}`);
      const cached = await opts.store.getEquityBars(underlying);
      equityByUnderlying.set(underlying, cached);
    }
  }

  // Determine earliest stock bar date to compute full weekend window list
  let minDateEt = addCalendarDays(todayEt, -180);
  for (const bars of equityByUnderlying.values()) {
    if (bars.length > 0 && bars[0].dateEt > minDateEt) {
      // Keep widest coverage across stored bars
    }
    if (bars.length > 0 && bars[0].dateEt < minDateEt) {
      minDateEt = bars[0].dateEt;
    }
  }
  const allWindows = buildWeekendWindows(minDateEt, todayEt);
  // Past weekends never change once both their Friday close and Monday open are stored, so the
  // 15-minute refresh re-scores only the weekends that ended in the last 16 days (plus the live one).
  const nowMs = opts.nowMs ?? Date.now();
  const windows = opts.full
    ? allWindows
    : allWindows.filter((w) => w.closeUtcMs >= nowMs - RECENT_WINDOW_LOOKBACK_MS);
  // Candles from a day before the earliest re-scored Friday close cover the Friday basis candle.
  const candleSinceSec =
    opts.full || windows.length === 0
      ? 0
      : Math.floor(Math.min(...windows.map((w) => w.closeUtcMs)) / 1000) - 86_400;

  let tokensSynced = 0;
  let gapsComputed = 0;

  // 2. Sync each token pool snapshot + OHLCV incrementally or fully
  for (const spec of tokens) {
    let activePoolAddress = spec.poolAddress;
    let liquidityUsd = spec.observedLiquidityUsd;
    let lastPriceUsd: number | null = null;
    let volume24hUsd: number | null = null;

    try {
      if (typeof (opts.coingecko as { getTokenPools?: unknown }).getTokenPools === "function") {
        try {
          const pools = await opts.coingecko.getTokenPools(spec.mint);
          const bestPool = selectDeepestStablecoinPool(pools, spec.mint);
          if (bestPool) activePoolAddress = bestPool.address;
        } catch (caught) {
          captureError(caught, "sync/backfill.ts:131", "warning");
          // Ignore when mock fetch or API doesn't expose /tokens/:mint/pools
        }
      }

      const pool = await opts.coingecko.getPoolInfo(activePoolAddress);
      liquidityUsd = pool.reserveInUsd ?? spec.observedLiquidityUsd;
      lastPriceUsd = pool.priceUsd || null;
      volume24hUsd = pool.volume24hUsd;

      await opts.store.upsertToken({
        symbol: spec.symbol,
        underlying: spec.underlying,
        issuer: spec.issuer,
        tier: spec.tier,
        mint: spec.mint,
        poolAddress: activePoolAddress,
        dexId: pool.dexId || spec.dexId,
        liquidityUsd,
        lastPriceUsd,
        volume24hUsd,
        updatedAt: pool.fetchedAt,
      });
    } catch (err) {
      captureError(err, "sync/backfill.ts:154", "warning");
      errors.push(`pool:${spec.symbol}: ${err instanceof Error ? err.message : String(err)}`);
    }

    try {
      const latestTs = await opts.store.getLatestOhlcvTimestamp(spec.symbol);
      const sinceSec =
        opts.full || latestTs === null
          ? Math.floor((opts.nowMs ?? Date.now()) / 1000) - maxPages * 1000 * 3600
          : Math.max(0, latestTs - 2 * 3600);
      const pages = opts.full || latestTs === null ? maxPages : 1;

      const fetchedCandles = await opts.coingecko.getPoolOhlcvHistory(activePoolAddress, sinceSec, pages);
      if (fetchedCandles.length > 0) {
        await opts.store.upsertTokenOhlcv(spec.symbol, fetchedCandles);
        if (lastPriceUsd === null) {
          lastPriceUsd = fetchedCandles[fetchedCandles.length - 1].close;
        }
      }
      tokensSynced += 1;
    } catch (err) {
      captureError(err, "sync/backfill.ts:174", "warning");
      errors.push(`ohlcv:${spec.symbol}: ${err instanceof Error ? err.message : String(err)}`);
    }

    const stockBars = equityByUnderlying.get(spec.underlying) ?? [];
    const allCandles = windows.length > 0 ? await opts.store.getTokenOhlcv(spec.symbol, candleSinceSec) : [];
    if (stockBars.length > 0 && allCandles.length > 0) {
      for (const checkpoint of CHECKPOINT_IDS) {
        const computed = evaluateWeekendWindows(windows, stockBars, allCandles, {
          symbol: spec.symbol,
          underlying: spec.underlying,
          issuer: spec.issuer,
          poolLiquidityUsd: liquidityUsd,
          preOpenHours,
          checkpoint,
        });
        await opts.store.upsertWeekendGaps(computed);
        gapsComputed += computed.length;
      }
    }
  }

  const run: SyncRunRecord = {
    id: `sync_${Date.now().toString(36)}`,
    mode: opts.full ? "full_backfill" : "incremental",
    startedAt,
    finishedAt: new Date().toISOString(),
    tokensSynced,
    gapsComputed,
    errors,
  };
  await opts.store.recordSyncRun(run);
  return run;
}

export async function recomputeGapsFromStore(
  store: TapeStore,
  tokens: readonly StockTokenSpec[] = TOKEN_UNIVERSE,
  preOpenHours = DEFAULT_PREOPEN_HOURS
): Promise<WeekendGapObservation[]> {
  const tokenRecords = new Map((await store.listTokens()).map((t) => [t.symbol, t]));
  const allComputed: WeekendGapObservation[] = [];

  for (const spec of tokens) {
    const stockBars = await store.getEquityBars(spec.underlying);
    const candles = await store.getTokenOhlcv(spec.symbol);
    if (stockBars.length === 0 || candles.length === 0) continue;

    const windows = buildWeekendWindows(stockBars[0].dateEt, stockBars[stockBars.length - 1].dateEt);
    const liq = tokenRecords.get(spec.symbol)?.liquidityUsd ?? spec.observedLiquidityUsd;
    for (const checkpoint of CHECKPOINT_IDS) {
      const rows = evaluateWeekendWindows(windows, stockBars, candles, {
        symbol: spec.symbol,
        underlying: spec.underlying,
        issuer: spec.issuer,
        poolLiquidityUsd: liq,
        preOpenHours,
        checkpoint,
      });
      await store.upsertWeekendGaps(rows);
      allComputed.push(...rows);
    }
  }
  return allComputed;
}

export async function buildLiveTapeSnapshot(
  store: TapeStore,
  nowMs = Date.now()
): Promise<LiveTapeSnapshot> {
  const { status, currentWindow } = getActiveOrUpcomingWeekendWindow(nowMs);
  const storedTokens = await store.listTokens();
  const tokenMap = new Map<string, StoredTokenRecord>(storedTokens.map((t) => [t.symbol, t]));
  const closeSec = Math.floor(currentWindow.closeUtcMs / 1000);
  const rows: LiveTokenTapeRow[] = [];

  for (const spec of TOKEN_UNIVERSE) {
    const rec = tokenMap.get(spec.symbol);
    const liquidityUsd = rec?.liquidityUsd ?? spec.observedLiquidityUsd;
    const equityBars = await store.getEquityBars(spec.underlying);
    const closeBar =
      [...equityBars].reverse().find((b) => b.dateEt <= currentWindow.closeDateEt) ??
      equityBars[equityBars.length - 1] ??
      null;

    // The live table needs the Friday close candle and at most the last few days of trading.
    const candles = await store.getTokenOhlcv(spec.symbol, closeSec - LIVE_CANDLE_LOOKBACK_SEC);
    const friCandle =
      [...candles].reverse().find((c) => c.timestampSec + 3600 <= closeSec) ?? null;

    const liveWindowCandles: OhlcvCandle[] =
      status === "weekend_live"
        ? candles.filter((c) => c.timestampSec >= closeSec && c.timestampSec * 1000 <= nowMs)
        : candles.slice(-24);

    const latestCandle = candles[candles.length - 1] ?? null;
    const rawTokenPriceUsd = rec?.lastPriceUsd ?? latestCandle?.close ?? null;
    const lastStockClose = closeBar?.close ?? null;
    const rawFridayPremiumPct =
      lastStockClose && friCandle ? (friCandle.close - lastStockClose) / lastStockClose : null;
    const rawSpotBasisPct =
      rawTokenPriceUsd && lastStockClose ? (rawTokenPriceUsd - lastStockClose) / lastStockClose : null;
    const rawLiveImpliedGapPct =
      rawTokenPriceUsd && friCandle
        ? rawTokenPriceUsd / friCandle.close - 1
        : rawTokenPriceUsd && lastStockClose
          ? rawTokenPriceUsd / lastStockClose - 1
          : null;

    const trust = assessPoolPriceTrust({
      priceUsd: rawTokenPriceUsd,
      liquidityUsd,
      fridayPremiumPct: rawFridayPremiumPct,
      spotBasisPct: rawSpotBasisPct,
      impliedGapPct: rawLiveImpliedGapPct,
    });

    const tokenPriceUsd = trust.ok ? rawTokenPriceUsd : null;
    const fridayPremiumPct =
      trust.ok && rawFridayPremiumPct != null && isBasisPlausible(rawFridayPremiumPct)
        ? rawFridayPremiumPct
        : null;
    const liveImpliedGapPct = trust.ok ? rawLiveImpliedGapPct : null;
    const liveImpliedOpen =
      trust.ok && lastStockClose !== null && liveImpliedGapPct !== null
        ? lastStockClose * (1 + liveImpliedGapPct)
        : null;

    const weekendVolumeUsd = liveWindowCandles.reduce((acc, c) => acc + c.volumeUsd, 0);
    const lowLiquidityWarning =
      !trust.ok ||
      liquidityUsd === null ||
      liquidityUsd < LOW_LIQUIDITY_USD_THRESHOLD ||
      (status === "weekend_live" && weekendVolumeUsd < LOW_WEEKEND_VOLUME_USD_THRESHOLD);

    rows.push({
      symbol: spec.symbol,
      underlying: spec.underlying,
      issuer: spec.issuer,
      tier: spec.tier,
      poolAddress: rec?.poolAddress ?? spec.poolAddress,
      lastStockClose,
      tokenPriceUsd,
      fridayPremiumPct,
      liveImpliedOpen,
      liveImpliedGapPct,
      weekendVolumeUsd,
      liquidityUsd,
      lowLiquidityWarning,
      priceReliable: trust.ok,
      priceFlagReason: trust.reason,
      hourlySeries: trust.ok
        ? liveWindowCandles.slice(-48).map((c) => ({
            timestampSec: c.timestampSec,
            close: c.close,
            impliedGapPct: friCandle ? c.close / friCandle.close - 1 : null,
          }))
        : [],
    });
  }

  const completed = await store.listWeekendGaps({ status: "complete" });
  const latestPrimary = completed.find((g) => g.issuer === "xStocks") ?? completed[0] ?? null;
  const lastCompletedWindowId = latestPrimary ? latestPrimary.windowId : null;
  const lastCompletedObservations = lastCompletedWindowId
    ? completed.filter((g) => g.windowId === lastCompletedWindowId)
    : [];

  return {
    mode: status,
    window: currentWindow,
    nowUtcIso: new Date(nowMs).toISOString(),
    rows,
    lastCompletedWindowId,
    lastCompletedObservations,
  };
}
