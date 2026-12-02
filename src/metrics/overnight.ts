import { buildOvernightWindows, formatUtcMsToEtDate } from "../market/calendar.js";
import type { TapeStore } from "../storage/tapeStore.js";
import { PRIMARY_TOKENS, TOKEN_UNIVERSE, type StockTokenSpec } from "../universe/tokens.js";
import {
  DEFAULT_PREOPEN_HOURS,
  evaluateWeekendWindows,
  summarizeCheckpoint,
  summarizeTokenAccuracy,
  type CheckpointId,
  type CheckpointSummary,
  type TokenAccuracySummary,
  type WeekendGapObservation,
} from "./engine.js";

export const OVERNIGHT_CHECKPOINTS: ReadonlyArray<{
  id: CheckpointId;
  shortLabel: string;
  caption: string;
}> = [
  { id: "fri_after_hours", shortLabel: "20:00 ET (After-hours over)", caption: "4h after NYSE close" },
  { id: "mon_pre_market", shortLabel: "04:00 ET (Before pre-market)", caption: "Overnight Solana only" },
  { id: "mon_pre_open", shortLabel: "09:30 ET (Next open)", caption: "Includes pre-market" },
];

export interface OvernightStudyResult {
  totalNights: number;
  totalPairs: number;
  checkpoints: Array<CheckpointSummary & { shortLabel: string; caption: string }>;
  tokenSummaries: Array<TokenAccuracySummary & { spec: StockTokenSpec }>;
  sampleObservations: WeekendGapObservation[];
}

export async function computeOvernightStudyFromStore(
  store: TapeStore,
  options: { preOpenHours?: number; tokens?: readonly StockTokenSpec[] } = {}
): Promise<OvernightStudyResult> {
  const preOpenHours = options.preOpenHours ?? DEFAULT_PREOPEN_HOURS;
  const universe = options.tokens ?? TOKEN_UNIVERSE;
  const storedTokens = await store.listTokens();
  const liqBySymbol = new Map(storedTokens.map((t) => [t.symbol, t.liquidityUsd]));

  const equityCache = new Map<string, Awaited<ReturnType<TapeStore["getEquityBars"]>>>();
  let minDate = "9999-99-99";
  let maxDate = "0000-00-00";

  for (const spec of universe) {
    if (!equityCache.has(spec.underlying)) {
      const bars = await store.getEquityBars(spec.underlying);
      equityCache.set(spec.underlying, bars);
      for (const b of bars) {
        if (b.dateEt < minDate) minDate = b.dateEt;
        if (b.dateEt > maxDate) maxDate = b.dateEt;
      }
    }
  }

  const windows = minDate < maxDate ? buildOvernightWindows(minDate, maxDate) : [];
  const allObs: WeekendGapObservation[] = [];

  for (const spec of universe) {
    const bars = equityCache.get(spec.underlying) ?? [];
    const candles = await store.getTokenOhlcv(spec.symbol);
    if (bars.length < 2 || candles.length === 0) continue;

    const liq = liqBySymbol.get(spec.symbol) ?? spec.observedLiquidityUsd;
    for (const cp of OVERNIGHT_CHECKPOINTS) {
      allObs.push(
        ...evaluateWeekendWindows(windows, bars, candles, {
          symbol: spec.symbol,
          underlying: spec.underlying,
          issuer: spec.issuer,
          poolLiquidityUsd: liq,
          preOpenHours,
          checkpoint: cp.id,
        })
      );
    }
  }

  const primaryObs = allObs.filter((o) => o.issuer === "xStocks" && o.dataStatus === "complete" && o.preOpenVolumeUsd > 0);
  const checkpoints = OVERNIGHT_CHECKPOINTS.map((meta) => ({
    ...summarizeCheckpoint(primaryObs, meta.id),
    shortLabel: meta.shortLabel,
    caption: meta.caption,
  }));

  const preMarketAll = allObs.filter(
    (o) => o.checkpoint === "mon_pre_market" && o.dataStatus === "complete" && o.preOpenVolumeUsd > 0
  );
  const tokenSummaries = universe.map((spec) => {
    const tokenRows = preMarketAll.filter((o) => o.symbol === spec.symbol);
    return {
      ...summarizeTokenAccuracy(tokenRows, {
        symbol: spec.symbol,
        underlying: spec.underlying,
        issuer: spec.issuer,
        latestLiquidityUsd: liqBySymbol.get(spec.symbol) ?? spec.observedLiquidityUsd,
      }),
      spec,
    };
  });

  const nightIds = new Set(preMarketAll.filter((o) => o.issuer === "xStocks").map((o) => o.windowId));
  return {
    totalNights: nightIds.size,
    totalPairs: preMarketAll.filter((o) => o.issuer === "xStocks").length,
    checkpoints,
    tokenSummaries,
    sampleObservations: [...preMarketAll].sort((a, b) => b.openUtcMs - a.openUtcMs).slice(0, 20),
  };
}

export function latestEtDateLabel(nowMs = Date.now()): string {
  return formatUtcMsToEtDate(nowMs);
}
