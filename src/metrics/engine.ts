import type { OhlcvCandle } from "../coingecko/client.js";
import type { WeekendWindow } from "../market/calendar.js";
import { addCalendarDays, etDateTimeToUtcMs } from "../market/calendar.js";
import type { EquityDailyBar } from "../market/yahoo.js";

export const DEFAULT_PREOPEN_HOURS = 4;

/**
 * Checkpoints at which the weekend token price is read. Each one is the end of the
 * averaging window; only candles that finish at or before it are used.
 * - fri_after_hours: US after-hours session ends (close + 4h; 20:00 ET on a normal Friday).
 * - sun_pre_futures: 18:00 ET on the evening before the reopening day, when CME equity
 *   index futures reopen. Before this point no US venue for these stocks or their index
 *   futures is trading, so the token price is the only live price.
 * - mon_pre_market: 04:00 ET on the reopening day, before US pre-market trading starts.
 * - mon_pre_open: the regular open (09:30 ET). Pre-market prices are public by then, so
 *   this checkpoint mostly shows that tokens track pre-market; it is not a forecast.
 */
export type CheckpointId = "fri_after_hours" | "sun_pre_futures" | "mon_pre_market" | "mon_pre_open";
export const CHECKPOINT_IDS: CheckpointId[] = [
  "fri_after_hours",
  "sun_pre_futures",
  "mon_pre_market",
  "mon_pre_open",
];
export const PRIMARY_CHECKPOINT: CheckpointId = "sun_pre_futures";
export const CHECKPOINT_LABELS: Record<CheckpointId, string> = {
  fri_after_hours: "Fri 20:00 ET (after-hours over)",
  sun_pre_futures: "Sun 18:00 ET (before futures reopen)",
  mon_pre_market: "Mon 04:00 ET (before pre-market)",
  mon_pre_open: "Mon 09:30 ET (open; pre-market known)",
};

export function checkpointUtcMs(w: WeekendWindow, id: CheckpointId): number {
  switch (id) {
    case "fri_after_hours":
      return w.closeUtcMs + 4 * 3600 * 1000;
    case "sun_pre_futures":
      return etDateTimeToUtcMs(addCalendarDays(w.openDateEt, -1), 18, 0);
    case "mon_pre_market":
      return etDateTimeToUtcMs(w.openDateEt, 4, 0);
    case "mon_pre_open":
    default:
      return w.openUtcMs;
  }
}
export const MIN_SAMPLE_SIZE_FOR_RANKING = 4;
export const LOW_LIQUIDITY_USD_THRESHOLD = 200_000;
export const LOW_WEEKEND_VOLUME_USD_THRESHOLD = 10_000;
export const MIN_TRUSTWORTHY_POOL_RESERVE_USD = 5_000;
export const MAX_PLAUSIBLE_BASIS_PCT = 0.20;

export function isBasisPlausible(basisPct: number | null | undefined): boolean {
  return basisPct != null && Number.isFinite(basisPct) && Math.abs(basisPct) <= MAX_PLAUSIBLE_BASIS_PCT;
}

export function isPoolReserveTrustworthy(liquidityUsd: number | null | undefined): boolean {
  return liquidityUsd != null && Number.isFinite(liquidityUsd) && liquidityUsd >= MIN_TRUSTWORTHY_POOL_RESERVE_USD;
}

export function assessPoolPriceTrust(opts: {
  priceUsd: number | null;
  liquidityUsd: number | null;
  fridayPremiumPct?: number | null;
  spotBasisPct?: number | null;
  impliedGapPct?: number | null;
}): { ok: boolean; reason: string | null } {
  if (opts.priceUsd == null || !Number.isFinite(opts.priceUsd) || opts.priceUsd <= 0) {
    return { ok: false, reason: "Missing pool price" };
  }
  if (!isPoolReserveTrustworthy(opts.liquidityUsd)) {
    return { ok: false, reason: "Pool reserve below $5K or unreported" };
  }
  if (opts.fridayPremiumPct != null && !isBasisPlausible(opts.fridayPremiumPct)) {
    return { ok: false, reason: "Friday basis exceeds ±20%" };
  }
  if (opts.spotBasisPct != null && !isBasisPlausible(opts.spotBasisPct)) {
    return { ok: false, reason: "Spot basis exceeds ±20%" };
  }
  if (opts.impliedGapPct != null && !isBasisPlausible(opts.impliedGapPct)) {
    return { ok: false, reason: "Implied basis exceeds ±20%" };
  }
  return { ok: true, reason: null };
}

export interface WeekendGapObservation {
  checkpoint: CheckpointId;
  checkpointUtcMs: number;
  symbol: string;
  underlying: string;
  issuer: string;
  windowId: string;
  closeDateEt: string;
  openDateEt: string;
  closeUtcMs: number;
  openUtcMs: number;
  durationHours: number;
  isEarlyClose: boolean;
  isExtendedHoliday: boolean;
  holidayNote: string | null;
  stockClosePrice: number;
  stockOpenPrice: number;
  tokenFriClosePrice: number;
  fridayPremiumPct: number;
  preOpenVwap: number;
  preOpenVwapHours: number;
  preOpenVolumeUsd: number;
  lastTradePrice: number;
  rawTokenGapPct: number;
  impliedOpenPrice: number;
  impliedGapPct: number;
  lastTradeImpliedGapPct: number;
  actualGapPct: number;
  absErrorPct: number;
  zeroBaselineAbsErrorPct: number;
  beatsZeroBaseline: boolean;
  directionHit: boolean;
  weekendVolumeUsd: number;
  weekendCandleCount: number;
  poolLiquidityUsd: number | null;
  lowLiquidityWarning: boolean;
  dataStatus: "complete" | "missing_token_data" | "implausible_basis";
}

export interface TokenAccuracySummary {
  symbol: string;
  underlying: string;
  issuer: string;
  sampleCount: number;
  hasMinimumSample: boolean;
  directionHitRate: number | null;
  lastTradeHitRate: number | null;
  impliedMaePct: number | null;
  zeroBaselineMaePct: number | null;
  maeEdgePct: number | null;
  beatsZeroBaselinePct: number | null;
  pearsonR: number | null;
  avgFridayPremiumPct: number | null;
  avgWeekendVolumeUsd: number | null;
  latestLiquidityUsd: number | null;
  lowLiquidityRate: number | null;
}

export interface ComputeWeekendOptions {
  symbol: string;
  underlying: string;
  issuer: string;
  poolLiquidityUsd: number | null;
  preOpenHours?: number;
  checkpoint?: CheckpointId;
}

export function findCloseCandle(candles: OhlcvCandle[], closeUtcMs: number): OhlcvCandle | null {
  const closeSec = Math.floor(closeUtcMs / 1000);
  // Strict zero-lookahead: candle [ts, ts+3600) must finish at or before US market close.
  const minAllowedSec = closeSec - 6 * 3600;
  let best: OhlcvCandle | null = null;
  for (const c of candles) {
    if (c.timestampSec + 3600 <= closeSec && c.timestampSec >= minAllowedSec) {
      if (!best || c.timestampSec > best.timestampSec) {
        best = c;
      }
    }
  }
  return best;
}

export function computeVwapOverPreOpenWindow(
  candles: OhlcvCandle[],
  closeUtcMs: number,
  openUtcMs: number,
  preOpenHours = DEFAULT_PREOPEN_HOURS
): {
  vwap: number | null;
  lastPrice: number | null;
  candleCount: number;
  volumeUsd: number;
} {
  const closeSec = Math.floor(closeUtcMs / 1000);
  const openSec = Math.floor(openUtcMs / 1000);
  const windowStartSec = Math.max(closeSec, openSec - preOpenHours * 3600);

  // Strict zero-lookahead: every included hourly bar [ts, ts+3600) finishes BEFORE Monday 09:30 ET open.
  const slice = candles.filter((c) => {
    const candleEndSec = c.timestampSec + 3600;
    return c.timestampSec >= closeSec && candleEndSec >= windowStartSec && candleEndSec <= openSec;
  });
  if (slice.length === 0) {
    return { vwap: null, lastPrice: null, candleCount: 0, volumeUsd: 0 };
  }

  let sumPv = 0;
  let sumVol = 0;
  let sumClose = 0;
  for (const c of slice) {
    sumPv += c.close * c.volumeUsd;
    sumVol += c.volumeUsd;
    sumClose += c.close;
  }

  const vwap = sumVol > 0 ? sumPv / sumVol : sumClose / slice.length;
  const lastPrice = slice[slice.length - 1].close;
  return {
    vwap,
    lastPrice,
    candleCount: slice.length,
    volumeUsd: sumVol,
  };
}

export function evaluateWeekendWindows(
  windows: WeekendWindow[],
  stockBars: EquityDailyBar[],
  tokenCandles: OhlcvCandle[],
  opts: ComputeWeekendOptions
): WeekendGapObservation[] {
  const preOpenHours = opts.preOpenHours ?? DEFAULT_PREOPEN_HOURS;
  const checkpoint: CheckpointId = opts.checkpoint ?? "mon_pre_open";
  const stockByDate = new Map(stockBars.map((b) => [b.dateEt, b]));
  const sortedCandles = [...tokenCandles].sort((a, b) => a.timestampSec - b.timestampSec);
  const results: WeekendGapObservation[] = [];

  for (const w of windows) {
    const friStock = stockByDate.get(w.closeDateEt);
    const monStock = stockByDate.get(w.openDateEt);
    if (!friStock || !monStock) continue;

    const closeSec = Math.floor(w.closeUtcMs / 1000);
    const cutoffUtcMs = Math.min(checkpointUtcMs(w, checkpoint), w.openUtcMs);
    const openSec = Math.floor(cutoffUtcMs / 1000);

    const weekendCandles = sortedCandles.filter(
      (c) => c.timestampSec >= closeSec && c.timestampSec + 3600 <= openSec
    );
    const weekendVolumeUsd = weekendCandles.reduce((acc, c) => acc + c.volumeUsd, 0);

    const friTokenCandle = findCloseCandle(sortedCandles, w.closeUtcMs);
    const preOpenStats = computeVwapOverPreOpenWindow(
      weekendCandles,
      w.closeUtcMs,
      cutoffUtcMs,
      preOpenHours
    );

    const actualGapPct = (monStock.open - friStock.close) / friStock.close;
    const zeroBaselineAbsErrorPct = Math.abs(actualGapPct);

    if (!friTokenCandle || preOpenStats.vwap === null || preOpenStats.lastPrice === null) {
      results.push({
        checkpoint,
        checkpointUtcMs: cutoffUtcMs,
        symbol: opts.symbol,
        underlying: opts.underlying,
        issuer: opts.issuer,
        windowId: w.id,
        closeDateEt: w.closeDateEt,
        openDateEt: w.openDateEt,
        closeUtcMs: w.closeUtcMs,
        openUtcMs: w.openUtcMs,
        durationHours: w.durationHours,
        isEarlyClose: w.isEarlyClose,
        isExtendedHoliday: w.isExtendedHoliday,
        holidayNote: w.holidayNote,
        stockClosePrice: friStock.close,
        stockOpenPrice: monStock.open,
        tokenFriClosePrice: friTokenCandle?.close ?? 0,
        fridayPremiumPct: 0,
        preOpenVwap: 0,
        preOpenVwapHours: 0,
        preOpenVolumeUsd: 0,
        lastTradePrice: 0,
        rawTokenGapPct: 0,
        impliedOpenPrice: 0,
        impliedGapPct: 0,
        lastTradeImpliedGapPct: 0,
        actualGapPct,
        absErrorPct: zeroBaselineAbsErrorPct,
        zeroBaselineAbsErrorPct,
        beatsZeroBaseline: false,
        directionHit: false,
        weekendVolumeUsd,
        weekendCandleCount: weekendCandles.length,
        poolLiquidityUsd: opts.poolLiquidityUsd,
        lowLiquidityWarning: true,
        dataStatus: "missing_token_data",
      });
      continue;
    }

    const tokenFriClosePrice = friTokenCandle.close;
    const fridayPremiumPct = (tokenFriClosePrice - friStock.close) / friStock.close;
    const rawTokenGapPct = (preOpenStats.vwap - friStock.close) / friStock.close;
    const thinPoolForGap =
      opts.poolLiquidityUsd === null || opts.poolLiquidityUsd < MIN_TRUSTWORTHY_POOL_RESERVE_USD;

    // Guard against stale/mismatched pools: any Friday basis beyond ±20% (or unbacked pool >±20% vs close) is flagged
    if (!isBasisPlausible(fridayPremiumPct) || (thinPoolForGap && !isBasisPlausible(rawTokenGapPct))) {
      results.push({
        checkpoint,
        checkpointUtcMs: cutoffUtcMs,
        symbol: opts.symbol,
        underlying: opts.underlying,
        issuer: opts.issuer,
        windowId: w.id,
        closeDateEt: w.closeDateEt,
        openDateEt: w.openDateEt,
        closeUtcMs: w.closeUtcMs,
        openUtcMs: w.openUtcMs,
        durationHours: w.durationHours,
        isEarlyClose: w.isEarlyClose,
        isExtendedHoliday: w.isExtendedHoliday,
        holidayNote: w.holidayNote,
        stockClosePrice: friStock.close,
        stockOpenPrice: monStock.open,
        tokenFriClosePrice,
        fridayPremiumPct,
        preOpenVwap: preOpenStats.vwap,
        preOpenVwapHours: preOpenStats.candleCount,
        preOpenVolumeUsd: preOpenStats.volumeUsd,
        lastTradePrice: preOpenStats.lastPrice,
        rawTokenGapPct,
        impliedOpenPrice: 0,
        impliedGapPct: 0,
        lastTradeImpliedGapPct: 0,
        actualGapPct,
        absErrorPct: zeroBaselineAbsErrorPct,
        zeroBaselineAbsErrorPct,
        beatsZeroBaseline: false,
        directionHit: false,
        weekendVolumeUsd,
        weekendCandleCount: weekendCandles.length,
        poolLiquidityUsd: opts.poolLiquidityUsd,
        lowLiquidityWarning: true,
        dataStatus: "implausible_basis",
      });
      continue;
    }

    // Remove baseline Friday premium multiplicatively: impliedOpen = vwap / (tokenFri / stockClose)
    const fridayBasisRatio = tokenFriClosePrice / friStock.close;
    const impliedOpenPrice = preOpenStats.vwap / fridayBasisRatio;
    const impliedGapPct = (impliedOpenPrice - friStock.close) / friStock.close;
    const lastTradeImpliedGapPct = preOpenStats.lastPrice / tokenFriClosePrice - 1;

    const absErrorPct = Math.abs(impliedGapPct - actualGapPct);
    const beatsZeroBaseline = absErrorPct < zeroBaselineAbsErrorPct;
    const directionHit =
      actualGapPct === 0 ? false : Math.sign(impliedGapPct) === Math.sign(actualGapPct);

    const lowLiquidityWarning =
      (opts.poolLiquidityUsd !== null && opts.poolLiquidityUsd < LOW_LIQUIDITY_USD_THRESHOLD) ||
      weekendVolumeUsd < LOW_WEEKEND_VOLUME_USD_THRESHOLD ||
      preOpenStats.candleCount === 0;

    results.push({
      checkpoint,
      checkpointUtcMs: cutoffUtcMs,
      symbol: opts.symbol,
      underlying: opts.underlying,
      issuer: opts.issuer,
      windowId: w.id,
      closeDateEt: w.closeDateEt,
      openDateEt: w.openDateEt,
      closeUtcMs: w.closeUtcMs,
      openUtcMs: w.openUtcMs,
      durationHours: w.durationHours,
      isEarlyClose: w.isEarlyClose,
      isExtendedHoliday: w.isExtendedHoliday,
      holidayNote: w.holidayNote,
      stockClosePrice: friStock.close,
      stockOpenPrice: monStock.open,
      tokenFriClosePrice,
      fridayPremiumPct,
      preOpenVwap: preOpenStats.vwap,
      preOpenVwapHours: preOpenStats.candleCount,
      preOpenVolumeUsd: preOpenStats.volumeUsd,
      lastTradePrice: preOpenStats.lastPrice,
      rawTokenGapPct,
      impliedOpenPrice,
      impliedGapPct,
      lastTradeImpliedGapPct,
      actualGapPct,
      absErrorPct,
      zeroBaselineAbsErrorPct,
      beatsZeroBaseline,
      directionHit,
      weekendVolumeUsd,
      weekendCandleCount: weekendCandles.length,
      poolLiquidityUsd: opts.poolLiquidityUsd,
      lowLiquidityWarning,
      dataStatus: "complete",
    });
  }

  return results;
}

export function pearsonCorrelation(xs: number[], ys: number[]): number | null {
  if (xs.length !== ys.length || xs.length < 2) return null;
  const n = xs.length;
  const meanX = xs.reduce((a, b) => a + b, 0) / n;
  const meanY = ys.reduce((a, b) => a + b, 0) / n;

  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  const denom = Math.sqrt(varX * varY);
  if (denom === 0) return null;
  return cov / denom;
}

export function summarizeTokenAccuracy(
  observations: WeekendGapObservation[],
  meta: { symbol: string; underlying: string; issuer: string; latestLiquidityUsd: number | null }
): TokenAccuracySummary {
  const valid = observations.filter((o) => o.dataStatus === "complete");
  const n = valid.length;
  if (n === 0) {
    return {
      symbol: meta.symbol,
      underlying: meta.underlying,
      issuer: meta.issuer,
      sampleCount: 0,
      hasMinimumSample: false,
      directionHitRate: null,
      lastTradeHitRate: null,
      impliedMaePct: null,
      zeroBaselineMaePct: null,
      maeEdgePct: null,
      beatsZeroBaselinePct: null,
      pearsonR: null,
      avgFridayPremiumPct: null,
      avgWeekendVolumeUsd: null,
      latestLiquidityUsd: meta.latestLiquidityUsd,
      lowLiquidityRate: null,
    };
  }

  const hits = valid.filter((o) => o.directionHit).length;
  const lastHits = valid.filter(
    (o) => o.actualGapPct !== 0 && Math.sign(o.lastTradeImpliedGapPct) === Math.sign(o.actualGapPct)
  ).length;
  const impliedMaePct = valid.reduce((a, o) => a + o.absErrorPct, 0) / n;
  const zeroBaselineMaePct = valid.reduce((a, o) => a + o.zeroBaselineAbsErrorPct, 0) / n;
  const beatsZeroCount = valid.filter((o) => o.beatsZeroBaseline).length;
  const avgFridayPremiumPct = valid.reduce((a, o) => a + o.fridayPremiumPct, 0) / n;
  const avgWeekendVolumeUsd = valid.reduce((a, o) => a + o.weekendVolumeUsd, 0) / n;
  const lowLiqCount = valid.filter((o) => o.lowLiquidityWarning).length;

  const r = pearsonCorrelation(
    valid.map((o) => o.impliedGapPct),
    valid.map((o) => o.actualGapPct)
  );

  return {
    symbol: meta.symbol,
    underlying: meta.underlying,
    issuer: meta.issuer,
    sampleCount: n,
    hasMinimumSample: n >= MIN_SAMPLE_SIZE_FOR_RANKING,
    directionHitRate: hits / n,
    lastTradeHitRate: lastHits / n,
    impliedMaePct,
    zeroBaselineMaePct,
    // Positive edge means model beats 0%-gap baseline (zeroBaselineMAE - impliedMAE > 0)
    maeEdgePct: zeroBaselineMaePct - impliedMaePct,
    beatsZeroBaselinePct: beatsZeroCount / n,
    pearsonR: r,
    avgFridayPremiumPct,
    avgWeekendVolumeUsd,
    latestLiquidityUsd: meta.latestLiquidityUsd,
    lowLiquidityRate: lowLiqCount / n,
  };
}

export interface WilsonInterval {
  low: number;
  high: number;
}

/**
 * Wilson score 95% confidence interval (z = 1.96) for a binomial proportion.
 */
export function wilsonInterval(hits: number, total: number, z = 1.96): WilsonInterval {
  if (total <= 0) return { low: 0, high: 0 };
  const p = hits / total;
  const z2 = z * z;
  const denom = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p) + z2 / (4 * total)) / total)) / denom;
  return {
    low: Math.max(0, center - margin),
    high: Math.min(1, center + margin),
  };
}

export interface CheckpointSummary {
  checkpoint: CheckpointId;
  label: string;
  pairCount: number;
  hits: number;
  hitRate: number | null;
  wilson95: WilsonInterval | null;
  distinctWeekends: number;
  clusteredHits: number;
  clusteredHitRate: number | null;
  avgMissPct: number | null;
  noChangeGuessMissPct: number | null;
}

export function summarizeCheckpoint(
  observations: WeekendGapObservation[],
  checkpoint: CheckpointId,
  tierFilter: { issuers?: string[] } = { issuers: ["xStocks"] }
): CheckpointSummary {
  const rows = observations.filter(
    (o) =>
      o.checkpoint === checkpoint &&
      o.dataStatus === "complete" &&
      o.preOpenVolumeUsd > 0 &&
      (!tierFilter.issuers || tierFilter.issuers.includes(o.issuer))
  );

  const pairCount = rows.length;
  if (pairCount === 0) {
    return {
      checkpoint,
      label: CHECKPOINT_LABELS[checkpoint],
      pairCount: 0,
      hits: 0,
      hitRate: null,
      wilson95: null,
      distinctWeekends: 0,
      clusteredHits: 0,
      clusteredHitRate: null,
      avgMissPct: null,
      noChangeGuessMissPct: null,
    };
  }

  const hits = rows.filter((o) => o.directionHit).length;
  const hitRate = hits / pairCount;
  const wilson95 = wilsonInterval(hits, pairCount);
  const avgMissPct = rows.reduce((a, o) => a + o.absErrorPct, 0) / pairCount;
  const noChangeGuessMissPct =
    rows.reduce((a, o) => a + o.zeroBaselineAbsErrorPct, 0) / pairCount;

  // Cluster by shared weekend window so correlated stocks are counted once per weekend
  const byWeekend = new Map<string, WeekendGapObservation[]>();
  for (const r of rows) {
    const arr = byWeekend.get(r.windowId) ?? [];
    arr.push(r);
    byWeekend.set(r.windowId, arr);
  }
  const distinctWeekends = byWeekend.size;
  let clusteredHits = 0;
  for (const group of byWeekend.values()) {
    const groupHits = group.filter((g) => g.directionHit).length;
    // Weekend-level equal-weighted hit share averaged across distinct weekends
    clusteredHits += groupHits / group.length;
  }

  return {
    checkpoint,
    label: CHECKPOINT_LABELS[checkpoint],
    pairCount,
    hits,
    hitRate,
    wilson95,
    distinctWeekends,
    clusteredHits,
    clusteredHitRate: distinctWeekends > 0 ? clusteredHits / distinctWeekends : null,
    avgMissPct,
    noChangeGuessMissPct,
  };
}

export function summarizeAllCheckpoints(
  observations: WeekendGapObservation[],
  tierFilter: { issuers?: string[] } = { issuers: ["xStocks"] }
): CheckpointSummary[] {
  return CHECKPOINT_IDS.map((cp) => summarizeCheckpoint(observations, cp, tierFilter));
}
