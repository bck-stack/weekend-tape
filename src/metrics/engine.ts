import type { OhlcvCandle } from "../coingecko/client.js";
import type { WeekendWindow } from "../market/calendar.js";
import type { EquityDailyBar } from "../market/yahoo.js";

export const DEFAULT_PREOPEN_HOURS = 4;
export const MIN_SAMPLE_SIZE_FOR_RANKING = 4;
export const LOW_LIQUIDITY_USD_THRESHOLD = 200_000;
export const LOW_WEEKEND_VOLUME_USD_THRESHOLD = 10_000;

export interface WeekendGapObservation {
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
  dataStatus: "complete" | "missing_token_data";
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
}

function findCloseCandle(candles: OhlcvCandle[], closeUtcMs: number): OhlcvCandle | null {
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
  const stockByDate = new Map(stockBars.map((b) => [b.dateEt, b]));
  const sortedCandles = [...tokenCandles].sort((a, b) => a.timestampSec - b.timestampSec);
  const results: WeekendGapObservation[] = [];

  for (const w of windows) {
    const friStock = stockByDate.get(w.closeDateEt);
    const monStock = stockByDate.get(w.openDateEt);
    if (!friStock || !monStock) continue;

    const closeSec = Math.floor(w.closeUtcMs / 1000);
    const openSec = Math.floor(w.openUtcMs / 1000);

    const weekendCandles = sortedCandles.filter(
      (c) => c.timestampSec >= closeSec && c.timestampSec + 3600 <= openSec
    );
    const weekendVolumeUsd = weekendCandles.reduce((acc, c) => acc + c.volumeUsd, 0);

    const friTokenCandle = findCloseCandle(sortedCandles, w.closeUtcMs);
    const preOpenStats = computeVwapOverPreOpenWindow(
      weekendCandles,
      w.closeUtcMs,
      w.openUtcMs,
      preOpenHours
    );

    const actualGapPct = (monStock.open - friStock.close) / friStock.close;
    const zeroBaselineAbsErrorPct = Math.abs(actualGapPct);

    if (!friTokenCandle || preOpenStats.vwap === null || preOpenStats.lastPrice === null) {
      results.push({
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
