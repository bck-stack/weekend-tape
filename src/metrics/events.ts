import rawStudy from "../../fixtures/events_5m_study.json";

export interface EventTrajectoryPoint {
  minutesAfter: number;
  timestampSec: number;
  priceUsd: number;
  movePct: number;
  progressFraction: number;
}

export interface AnalyzedNewsEvent {
  id: string;
  title: string;
  category: string;
  symbol: string;
  underlying: string;
  poolAddress: string;
  releaseIso: string;
  releaseLabelEt: string;
  sourceUrl: string;
  sourceLabel: string;
  requestUrl: string;
  recordedAt: string;
  prevDateEt: string;
  nextDateEt: string;
  equityPrevClose: number;
  equityNextOpen: number;
  targetEquityGapPct: number;
  preEventPrice: number;
  post4hPrice: number;
  solana4hMovePct: number;
  minutesTo50Pct: number | null;
  minutesTo80Pct: number | null;
  trajectory: EventTrajectoryPoint[];
}

interface RawEventEntry {
  id: string;
  title: string;
  category: string;
  symbol: string;
  underlying: string;
  poolAddress: string;
  releaseIso: string;
  releaseLabelEt: string;
  sourceUrl: string;
  sourceLabel: string;
  request_url: string;
  recorded_at: string;
  equityRef: {
    prevDateEt: string;
    prevClose: number;
    nextDateEt: string;
    nextOpen: number;
  };
  ohlcv_5m: number[][];
}

export function analyzeEventEntry(ev: RawEventEntry): AnalyzedNewsEvent | null {
  const relSec = Math.floor(Date.parse(ev.releaseIso) / 1000);
  const sorted = [...ev.ohlcv_5m].sort((a, b) => a[0] - b[0]);
  const preBars = sorted.filter((b) => b[0] <= relSec);
  const postBars = sorted.filter((b) => b[0] >= relSec);
  if (preBars.length === 0 || postBars.length === 0) return null;

  const preEventPrice = preBars[preBars.length - 1][4];
  const post4hPrice = postBars[postBars.length - 1][4];
  const targetEquityGapPct = ev.equityRef.nextOpen / ev.equityRef.prevClose - 1;
  const solana4hMovePct = post4hPrice / preEventPrice - 1;

  let minutesTo50Pct: number | null = null;
  let minutesTo80Pct: number | null = null;
  const trajectory: EventTrajectoryPoint[] = [];

  for (const bar of postBars) {
    const minutesAfter = Math.max(0, Math.round((bar[0] + 300 - relSec) / 60));
    const priceUsd = bar[4];
    const movePct = priceUsd / preEventPrice - 1;
    const progressFraction =
      Math.abs(targetEquityGapPct) > 1e-4 ? movePct / targetEquityGapPct : 0;

    if (minutesTo50Pct === null && progressFraction >= 0.5) {
      minutesTo50Pct = minutesAfter;
    }
    if (minutesTo80Pct === null && progressFraction >= 0.8) {
      minutesTo80Pct = minutesAfter;
    }

    trajectory.push({
      minutesAfter,
      timestampSec: bar[0],
      priceUsd,
      movePct,
      progressFraction,
    });
  }

  return {
    id: ev.id,
    title: ev.title,
    category: ev.category,
    symbol: ev.symbol,
    underlying: ev.underlying,
    poolAddress: ev.poolAddress,
    releaseIso: ev.releaseIso,
    releaseLabelEt: ev.releaseLabelEt,
    sourceUrl: ev.sourceUrl,
    sourceLabel: ev.sourceLabel,
    requestUrl: ev.request_url,
    recordedAt: ev.recorded_at,
    prevDateEt: ev.equityRef.prevDateEt,
    nextDateEt: ev.equityRef.nextDateEt,
    equityPrevClose: ev.equityRef.prevClose,
    equityNextOpen: ev.equityRef.nextOpen,
    targetEquityGapPct,
    preEventPrice,
    post4hPrice,
    solana4hMovePct,
    minutesTo50Pct,
    minutesTo80Pct,
    trajectory,
  };
}

export function getAnalyzedNewsEvents(): AnalyzedNewsEvent[] {
  const entries = (rawStudy.events ?? []) as RawEventEntry[];
  return entries
    .map(analyzeEventEntry)
    .filter((e): e is AnalyzedNewsEvent => e !== null)
    .sort((a, b) => (a.minutesTo80Pct ?? 999) - (b.minutesTo80Pct ?? 999));
}
