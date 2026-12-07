import {
  CHECKPOINT_IDS,
  isBasisPlausible,
  summarizeCheckpoint,
  type CheckpointId,
  type CheckpointSummary,
  type WeekendGapObservation,
} from "../metrics/engine.js";
import type { StoredMondayNote, TapeStore } from "../storage/tapeStore.js";
import { escHtml, fmtPct, fmtPp, fmtUsd } from "../web/layout.js";

export interface MondayNoteMetrics {
  windowId: string;
  closeDateEt: string;
  openDateEt: string;
  durationHours: number;
  isEarlyClose: boolean;
  isExtendedHoliday: boolean;
  tokenCount: number;
  hits: number;
  hitRate: number;
  modelMaePct: number;
  zeroBaselineMaePct: number;
  totalWeekendVolumeUsd: number;
  checkpointProgression: CheckpointSummary[];
  leadMoverLadder?: {
    symbol: string;
    underlying: string;
    friAfterHoursPct: number | null;
    sunPreFuturesPct: number | null;
    monPreMarketPct: number | null;
    actualGapPct: number;
  };
  closestCall: { symbol: string; impliedGapPct: number; actualGapPct: number; absErrorPct: number };
  biggestMiss: { symbol: string; impliedGapPct: number; actualGapPct: number; absErrorPct: number };
  topMovers: Array<{
    symbol: string;
    underlying: string;
    impliedGapPct: number;
    actualGapPct: number;
    absErrorPct: number;
    directionHit: boolean;
    weekendVolumeUsd: number;
  }>;
}

export interface GenerateNoteOptions {
  store: TapeStore;
  windowId?: string;
}

export function buildMondayNoteMetrics(
  windowId: string,
  rows: WeekendGapObservation[]
): MondayNoteMetrics {
  const windowRows = rows.filter(
    (r) => r.windowId === windowId && r.dataStatus === "complete" && isBasisPlausible(r.fridayPremiumPct)
  );
  const primaryRows = windowRows.filter((r) => r.issuer === "xStocks");
  const baseRows = primaryRows.length > 0 ? primaryRows : windowRows;

  // Prefer mon_pre_market (04:00 ET, before pre-market) for the Monday summary, falling back cleanly
  const byCheckpoint = new Map<CheckpointId, WeekendGapObservation[]>();
  for (const cp of CHECKPOINT_IDS) {
    byCheckpoint.set(
      cp,
      baseRows.filter((r) => r.checkpoint === cp && r.preOpenVolumeUsd > 0)
    );
  }

  const candidates =
    (byCheckpoint.get("mon_pre_market")?.length ?? 0) > 0
      ? byCheckpoint.get("mon_pre_market")!
      : (byCheckpoint.get("mon_pre_open")?.length ?? 0) > 0
        ? byCheckpoint.get("mon_pre_open")!
        : baseRows;

  if (candidates.length === 0) {
    throw new Error(`No completed token observations available for window ${windowId}`);
  }

  const hits = candidates.filter((r) => r.directionHit).length;
  const hitRate = hits / candidates.length;
  const modelMaePct = candidates.reduce((a, r) => a + r.absErrorPct, 0) / candidates.length;
  const zeroBaselineMaePct =
    candidates.reduce((a, r) => a + r.zeroBaselineAbsErrorPct, 0) / candidates.length;
  const monOpenRows = byCheckpoint.get("mon_pre_open") ?? candidates;
  const totalWeekendVolumeUsd = monOpenRows.reduce((a, r) => a + r.weekendVolumeUsd, 0);

  const byErr = [...candidates].sort((a, b) => a.absErrorPct - b.absErrorPct);
  const closest = byErr[0];
  const biggestMiss = byErr[byErr.length - 1];
  const byMove = [...candidates].sort(
    (a, b) => Math.abs(b.actualGapPct) - Math.abs(a.actualGapPct)
  );

  const checkpointProgression = CHECKPOINT_IDS.map((cp) =>
    summarizeCheckpoint(windowRows, cp, {
      issuers: primaryRows.length > 0 ? ["xStocks"] : undefined,
    })
  );

  const topSym = byMove[0]?.symbol;
  let leadMoverLadder: MondayNoteMetrics["leadMoverLadder"];
  if (topSym) {
    const findGap = (cp: CheckpointId) =>
      baseRows.find((r) => r.symbol === topSym && r.checkpoint === cp)?.impliedGapPct ?? null;
    leadMoverLadder = {
      symbol: topSym,
      underlying: byMove[0].underlying,
      friAfterHoursPct: findGap("fri_after_hours"),
      sunPreFuturesPct: findGap("sun_pre_futures"),
      monPreMarketPct: findGap("mon_pre_market"),
      actualGapPct: byMove[0].actualGapPct,
    };
  }

  return {
    windowId,
    closeDateEt: candidates[0].closeDateEt,
    openDateEt: candidates[0].openDateEt,
    durationHours: candidates[0].durationHours,
    isEarlyClose: candidates[0].isEarlyClose,
    isExtendedHoliday: candidates[0].isExtendedHoliday,
    tokenCount: candidates.length,
    hits,
    hitRate,
    modelMaePct,
    zeroBaselineMaePct,
    totalWeekendVolumeUsd,
    checkpointProgression,
    leadMoverLadder,
    closestCall: {
      symbol: closest.symbol,
      impliedGapPct: closest.impliedGapPct,
      actualGapPct: closest.actualGapPct,
      absErrorPct: closest.absErrorPct,
    },
    biggestMiss: {
      symbol: biggestMiss.symbol,
      impliedGapPct: biggestMiss.impliedGapPct,
      actualGapPct: biggestMiss.actualGapPct,
      absErrorPct: biggestMiss.absErrorPct,
    },
    topMovers: byMove.map((r) => ({
      symbol: r.symbol,
      underlying: r.underlying,
      impliedGapPct: r.impliedGapPct,
      actualGapPct: r.actualGapPct,
      absErrorPct: r.absErrorPct,
      directionHit: r.directionHit,
      weekendVolumeUsd: r.weekendVolumeUsd,
    })),
  };
}

function buildDeterministicNoteBody(m: MondayNoteMetrics): {
  title: string;
  markdownBody: string;
  xThread: string[];
} {
  const title = `Weekend Tape Note — ${m.closeDateEt} -> ${m.openDateEt} Monday Open`;
  const beatStr =
    m.modelMaePct < m.zeroBaselineMaePct
      ? `beat the "no change" guess by ${fmtPp(m.zeroBaselineMaePct - m.modelMaePct, 2, false)}`
      : `missed by ${fmtPp(m.modelMaePct - m.zeroBaselineMaePct, 2, false)} more than guessing "no change"`;

  const ladderSentence = m.leadMoverLadder
    ? `By Sunday 18:00 ET (before equity futures reopened), Solana had ${m.leadMoverLadder.underlying} (${m.leadMoverLadder.symbol}) at ${fmtPct(
        m.leadMoverLadder.sunPreFuturesPct,
        1,
        true
      )}; by 04:00 ET Monday (before US pre-market) ${fmtPct(
        m.leadMoverLadder.monPreMarketPct,
        1,
        true
      )}; Wall Street opened ${fmtPct(m.leadMoverLadder.actualGapPct, 1, true)}.`
    : "";

  const cpSummaryLines = m.checkpointProgression
    .filter((c) => c.pairCount > 0)
    .map(
      (c) =>
        `- **${c.label}**: **${fmtPct(c.hitRate, 1, false)}** direction right (${c.hits}/${c.pairCount}), average miss ${fmtPct(
          c.avgMissPct,
          2,
          false
        )} vs "no change" miss ${fmtPct(c.noChangeGuessMissPct, 2, false)}`
    )
    .join("\n");

  const leadLines = m.topMovers
    .slice(0, 4)
    .map(
      (t) =>
        `- **${t.symbol} (${t.underlying})**: Solana implied ${fmtPct(t.impliedGapPct)} vs Actual ${fmtPct(
          t.actualGapPct
        )} (${t.directionHit ? "RIGHT" : "WRONG"}, miss ${fmtPct(t.absErrorPct, 2, false)}, wkd vol ${fmtUsd(
          t.weekendVolumeUsd,
          true
        )})`
    )
    .join("\n");

  const markdownBody = [
    ladderSentence,
    `Across **${m.tokenCount} primary Solana stocks** during the ${m.durationHours}h weekend window (${m.closeDateEt} close to ${m.openDateEt} open), by 04:00 ET Monday (before US pre-market) Solana pointed the right way on **${m.hits}/${m.tokenCount} names (${fmtPct(m.hitRate, 1, false)})** with an average miss of **${fmtPct(m.modelMaePct, 2, false)}** vs **${fmtPct(m.zeroBaselineMaePct, 2, false)}** for a naive "no change" guess (${beatStr}), backed by **${fmtUsd(m.totalWeekendVolumeUsd, true)}** in weekend DEX volume.`,
    `**Closest read:** ${m.closestCall.symbol} implied ${fmtPct(m.closestCall.impliedGapPct)} vs actual ${fmtPct(m.closestCall.actualGapPct)} (${fmtPct(m.closestCall.absErrorPct, 2, false)} miss). **Largest miss:** ${m.biggestMiss.symbol} implied ${fmtPct(m.biggestMiss.impliedGapPct)} vs actual ${fmtPct(m.biggestMiss.actualGapPct)}.`,
    `### When Did Solana Know? (Checkpoint Ladder)\n${cpSummaryLines}`,
    `### Stock Scorecard (04:00 ET Checkpoint)\n${leadLines}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const sunCp = m.checkpointProgression.find((c) => c.checkpoint === "sun_pre_futures");
  const monCp = m.checkpointProgression.find((c) => c.checkpoint === "mon_pre_market");
  const post1 = `1/3 ${ladderSentence || `Weekend Tape (${m.closeDateEt} -> ${m.openDateEt}): ${m.hits}/${m.tokenCount} (${fmtPct(m.hitRate, 1, false)}) pointed the right way by 04:00 ET Monday.`} Data by CoinGecko API.`;
  const post2 = `2/3 Checkpoint ladder this weekend: Sun 18:00 ET (pre-futures) ${fmtPct(sunCp?.hitRate, 0, false)} right -> Mon 04:00 ET (pre-market) ${fmtPct(monCp?.hitRate, 0, false)} right. Avg miss ${fmtPct(m.modelMaePct, 2, false)} vs "no change" guess ${fmtPct(m.zeroBaselineMaePct, 2, false)}.`;
  const post3 = `3/3 Biggest moves (04:00 ET read -> actual open):\n${m.topMovers
    .slice(0, 3)
    .map(
      (t) =>
        `${t.symbol}: ${fmtPct(t.impliedGapPct)} -> ${fmtPct(t.actualGapPct)} (${t.directionHit ? "RIGHT" : "WRONG"})`
    )
    .join("\n")}\n\nData by @coingecko_api · Built for @superteam`;

  return { title, markdownBody, xThread: [post1, post2, post3] };
}

export async function generateAndStoreMondayNote(
  opts: GenerateNoteOptions
): Promise<StoredMondayNote> {
  const allGaps = await opts.store.listWeekendGaps({ status: "complete" });
  if (allGaps.length === 0) {
    throw new Error("Cannot generate Monday note: no completed weekend gaps stored.");
  }

  let windowId = opts.windowId;
  if (!windowId) {
    const preferred = allGaps.find((g) => g.issuer === "xStocks") ?? allGaps[0];
    windowId = preferred.windowId;
  }

  const metrics = buildMondayNoteMetrics(windowId, allGaps);
  const det = buildDeterministicNoteBody(metrics);

  const note: StoredMondayNote = {
    windowId: metrics.windowId,
    closeDateEt: metrics.closeDateEt,
    openDateEt: metrics.openDateEt,
    title: det.title,
    markdownBody: det.markdownBody,
    xThread: det.xThread,
    metricsJson: JSON.stringify(metrics),
    llmGrounded: false,
    createdAt: new Date().toISOString(),
  };
  await opts.store.upsertMondayNote(note);
  return note;
}

/** Gap colours as on the site's tables: green up, red down, ink for flat. */
function signFill(pct: number): string {
  if (pct > 0) return "#126b3d";
  if (pct < 0) return "#a62626";
  return "#16181d";
}

export function renderMondayShareCardSvg(note: StoredMondayNote): string {
  const m = JSON.parse(note.metricsJson) as MondayNoteMetrics;
  const sunCp = m.checkpointProgression.find((c) => c.checkpoint === "sun_pre_futures");
  const monCp = m.checkpointProgression.find((c) => c.checkpoint === "mon_pre_market");

  const rows = m.topMovers.slice(0, 4);
  const rowSvg = rows
    .map((t, i) => {
      const y = 304 + i * 62;
      const badgeColor = t.directionHit ? "#126b3d" : "#a62626";
      const badgeText = t.directionHit ? "RIGHT" : "MISS";
      return `
        <rect x="64" y="${y}" width="1072" height="50" rx="8" fill="#ffffff" stroke="#dad5c9" />
        <text x="86" y="${y + 32}" font-family="Inter, sans-serif" font-size="21" font-weight="700" fill="#16181d">${escHtml(t.symbol)}</text>
        <text x="230" y="${y + 32}" font-family="Inter, sans-serif" font-size="18" fill="#5b616e">${escHtml(t.underlying)}</text>
        <text x="395" y="${y + 32}" font-family="Inter, sans-serif" font-size="19" fill="#5b616e">Solana: <tspan fill="${signFill(t.impliedGapPct)}">${escHtml(fmtPct(t.impliedGapPct))}</tspan></text>
        <text x="635" y="${y + 32}" font-family="Inter, sans-serif" font-size="19" fill="#5b616e">Opened: <tspan fill="${signFill(t.actualGapPct)}">${escHtml(fmtPct(t.actualGapPct))}</tspan></text>
        <text x="855" y="${y + 32}" font-family="Inter, sans-serif" font-size="18" fill="#5b616e">Miss: ${escHtml(fmtPct(t.absErrorPct, 2, false))}</text>
        <rect x="1032" y="${y + 11}" width="84" height="28" rx="14" fill="${badgeColor}" />
        <text x="1074" y="${y + 30}" text-anchor="middle" font-family="Inter, sans-serif" font-size="14" font-weight="700" fill="#ffffff">${badgeText}</text>
      `;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
    <rect width="1200" height="630" fill="#f6f4ef" />
    <rect x="36" y="32" width="1128" height="566" rx="18" fill="#f6f4ef" stroke="#16181d" stroke-width="2" />
    <text x="64" y="84" font-family="Inter, sans-serif" font-size="18" font-weight="700" fill="#0f5c4d">WEEKEND TAPE · SOLANA X WALL STREET</text>
    <text x="1136" y="84" text-anchor="end" font-family="Inter, sans-serif" font-size="18" fill="#5b616e">${escHtml(m.closeDateEt)} to ${escHtml(m.openDateEt)}</text>
    <text x="64" y="132" font-family="Inter, sans-serif" font-size="33" font-weight="700" fill="#16181d">When Did Solana Know? Monday Open Scorecard</text>

    <rect x="64" y="164" width="252" height="106" rx="10" fill="#ffffff" stroke="#dad5c9" />
    <text x="84" y="194" font-family="Inter, sans-serif" font-size="13" font-weight="700" fill="#5b616e">SUN 18:00 ET (PRE-FUTURES)</text>
    <text x="84" y="242" font-family="Inter, sans-serif" font-size="34" font-weight="700" fill="#0f5c4d">${escHtml(fmtPct(sunCp?.hitRate ?? m.hitRate, 1, false))}</text>

    <rect x="336" y="164" width="252" height="106" rx="10" fill="#ffffff" stroke="#dad5c9" />
    <text x="356" y="194" font-family="Inter, sans-serif" font-size="13" font-weight="700" fill="#5b616e">MON 04:00 ET (PRE-MARKET)</text>
    <text x="356" y="242" font-family="Inter, sans-serif" font-size="34" font-weight="700" fill="#126b3d">${escHtml(fmtPct(monCp?.hitRate ?? m.hitRate, 1, false))}</text>

    <rect x="608" y="164" width="252" height="106" rx="10" fill="#ffffff" stroke="#dad5c9" />
    <text x="628" y="194" font-family="Inter, sans-serif" font-size="13" font-weight="700" fill="#5b616e">SOLANA AVG MISS</text>
    <text x="628" y="242" font-family="Inter, sans-serif" font-size="34" font-weight="700" fill="#16181d">${escHtml(fmtPct(m.modelMaePct, 2, false))}</text>

    <rect x="880" y="164" width="256" height="106" rx="10" fill="#ffffff" stroke="#dad5c9" />
    <text x="900" y="194" font-family="Inter, sans-serif" font-size="13" font-weight="700" fill="#5b616e">"NO CHANGE" GUESS MISS</text>
    <text x="900" y="242" font-family="Inter, sans-serif" font-size="34" font-weight="700" fill="#5b616e">${escHtml(fmtPct(m.zeroBaselineMaePct, 2, false))}</text>

    ${rowSvg}
    <text x="64" y="580" font-family="Inter, sans-serif" font-size="15" fill="#5b616e">Adjusted for Friday close basis · Checked before US pre-market (04:00 ET)</text>
    <text x="1136" y="580" text-anchor="end" font-family="Inter, sans-serif" font-size="15" font-weight="700" fill="#5b616e">Data by CoinGecko API</text>
  </svg>`;
}
