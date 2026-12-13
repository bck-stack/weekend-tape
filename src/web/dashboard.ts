import type { HourlyCurve } from "../metrics/hourlyCurve.js";
import {
  CHECKPOINT_IDS,
  isBasisPlausible,
  isPoolReserveTrustworthy,
  LOW_LIQUIDITY_USD_THRESHOLD,
  type CheckpointId,
  type CheckpointSummary,
  type TokenAccuracySummary,
  type WeekendGapObservation,
} from "../metrics/engine.js";
import type { LiveTapeSnapshot, LiveTokenTapeRow } from "../sync/backfill.js";
import type { SyncRunRecord } from "../storage/tapeStore.js";
import type { StockTokenSpec } from "../universe/tokens.js";
import { escHtml, fmtPct, fmtPp, fmtUsd, formatHumanUtc, renderPageShell, formatHumanDay, formatWindowId } from "./layout.js";

export interface DashboardRenderInput {
  /** Public origin for absolute link-preview URLs. */
  origin?: string;
  activeCheckpoint: CheckpointId;
  checkpointSummaries: CheckpointSummary[];
  summaries: Array<TokenAccuracySummary & { spec: StockTokenSpec }>;
  observations: WeekendGapObservation[];
  live: LiveTapeSnapshot;
  lastSync: SyncRunRecord | null;
  latestNoteWindowId: string | null;
  /** Hour-by-hour miss curve (cached; null when not computed yet). */
  curve?: HourlyCurve | null;
}

const SHORT_CP_NAMES: Record<CheckpointId, string> = {
  fri_after_hours: "Fri 20:00 ET",
  sun_pre_futures: "Sun 18:00 ET",
  mon_pre_market: "Mon 04:00 ET",
  mon_pre_open: "Mon 09:30 ET",
};

const SHORT_CP_SUBS: Record<CheckpointId, string> = {
  fri_after_hours: "After-hours over",
  sun_pre_futures: "Before futures open",
  mon_pre_market: "Before pre-market",
  mon_pre_open: "Includes US pre-market",
};

function renderWhenDidSolanaKnowSvg(checkpoints: CheckpointSummary[]): string {
  const w = 760;
  const h = 290;
  const padL = 54;
  const padR = 24;
  const padT = 26;
  const chartH = 152;
  const innerW = w - padL - padR;
  const slotW = innerW / 4;
  const barW = 74;

  const y50 = padT + chartH * 0.5;
  const barItems = checkpoints
    .map((cp, i) => {
      const cx = padL + slotW * (i + 0.5);
      const pct = cp.hitRate ?? 0;
      const barH = Math.max(2, pct * chartH);
      const barY = padT + chartH - barH;
      const fill =
        cp.checkpoint === "mon_pre_market"
          ? "#126b3d"
          : cp.checkpoint === "mon_pre_open"
            ? "#8a9590"
            : "#4e7a71";

      const pctText = cp.hitRate != null ? `${(cp.hitRate * 100).toFixed(1)}%` : "N/A";
      const countText = cp.pairCount > 0 ? `${cp.hits}/${cp.pairCount}` : "0/0";
      const missText =
        cp.avgMissPct != null && cp.noChangeGuessMissPct != null
          ? `Avg miss ${(cp.avgMissPct * 100).toFixed(2)}% vs ${(cp.noChangeGuessMissPct * 100).toFixed(2)}%`
          : "No data";
      const ciText =
        cp.wilson95 != null
          ? `95% CI ${(cp.wilson95.low * 100).toFixed(0)}–${(cp.wilson95.high * 100).toFixed(0)}%`
          : "";

      return `<g>
        <title>${escHtml(cp.label)}: ${pctText} direction right (${countText}) · ${missText} · ${ciText}</title>
        <rect x="${(cx - barW / 2).toFixed(1)}" y="${barY.toFixed(1)}" width="${barW}" height="${barH.toFixed(1)}" fill="${fill}" rx="5" />
        <text x="${cx.toFixed(1)}" y="${Math.max(padT + 14, barY - 7).toFixed(1)}" text-anchor="middle" font-size="14" font-weight="750" fill="#16181d">${escHtml(pctText)}</text>
        <text x="${cx.toFixed(1)}" y="${(padT + chartH + 18).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="#16181d">${escHtml(SHORT_CP_NAMES[cp.checkpoint])}</text>
        <text x="${cx.toFixed(1)}" y="${(padT + chartH + 34).toFixed(1)}" text-anchor="middle" font-size="11" fill="#525866">${escHtml(SHORT_CP_SUBS[cp.checkpoint])}</text>
        <text x="${cx.toFixed(1)}" y="${(padT + chartH + 52).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="#126b3d" font-weight="650">${escHtml(missText)}</text>
        <text x="${cx.toFixed(1)}" y="${(padT + chartH + 68).toFixed(1)}" text-anchor="middle" font-size="10" fill="#525866">${escHtml(countText)}${ciText ? ` · ${ciText}` : ""}</text>
      </g>`;
    })
    .join("");

  return `<div class="hero-ladder-desktop">
    <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="When did Solana know checkpoint bar chart" style="width:100%;height:auto;display:block;">
      <rect x="${padL}" y="${padT}" width="${innerW}" height="${chartH}" fill="#fbfaf7" stroke="#dad5c9" />
      <text x="${padL - 8}" y="${padT + 10}" text-anchor="end" font-size="10.5" fill="#525866">100%</text>
      <text x="${padL - 8}" y="${y50 + 4}" text-anchor="end" font-size="10.5" fill="#525866">50%</text>
      <text x="${padL - 8}" y="${padT + chartH}" text-anchor="end" font-size="10.5" fill="#525866">0%</text>
      ${barItems}
      <line x1="${padL}" y1="${y50.toFixed(1)}" x2="${w - padR}" y2="${y50.toFixed(1)}" stroke="#8c4b00" stroke-width="1.6" stroke-dasharray="5,4" />
      <rect x="${padL + 8}" y="${(y50 - 20).toFixed(1)}" width="108" height="16" rx="4" fill="#fbfaf7" fill-opacity="0.94" stroke="#e2d5be" stroke-width="0.8" />
      <text x="${padL + 13}" y="${(y50 - 8).toFixed(1)}" font-size="11" font-weight="700" fill="#8c4b00">50% coin-flip line</text>
      <text x="${w - padR}" y="${h - 8}" text-anchor="end" font-size="10" fill="#525866">Data by CoinGecko API</text>
    </svg>
  </div>
  <div class="hero-ladder-mobile" aria-label="When did Solana know mobile summary">
    <div class="hero-ladder-mobile-head">
      <span><strong>Direction Right</strong> across 4 checkpoints</span>
      <span style="color:#8c4b00;font-weight:700;">Dashed line = 50% coin-flip</span>
    </div>
    ${checkpoints
      .map((cp) => {
        const pct = cp.hitRate ?? 0;
        const widthPct = Math.max(2, Math.min(100, pct * 100));
        const pctText = cp.hitRate != null ? `${(cp.hitRate * 100).toFixed(1)}%` : "N/A";
        const barColor =
          cp.checkpoint === "mon_pre_market"
            ? "#126b3d"
            : cp.checkpoint === "mon_pre_open"
              ? "#8a9590"
              : "#4e7a71";
        const missText =
          cp.avgMissPct != null && cp.noChangeGuessMissPct != null
            ? `Avg miss ${(cp.avgMissPct * 100).toFixed(2)}% vs ${(cp.noChangeGuessMissPct * 100).toFixed(2)}% "no change"`
            : "No completed weekends";
        return `<div class="mobile-ladder-row">
          <div class="mobile-ladder-top">
            <span class="mobile-ladder-title">${escHtml(SHORT_CP_NAMES[cp.checkpoint])} <span style="font-weight:400;color:var(--muted);font-size:0.86rem;">· ${escHtml(SHORT_CP_SUBS[cp.checkpoint])}</span></span>
            <span class="mobile-ladder-pct">${escHtml(pctText)}</span>
          </div>
          <div class="mobile-ladder-track">
            <div class="mobile-ladder-fill" style="width:${widthPct.toFixed(1)}%;background:${barColor};"></div>
            <div class="mobile-ladder-coin" title="50% coin-flip baseline"></div>
          </div>
          <div class="mobile-ladder-meta">
            <span>${escHtml(missText)}</span>
            <span class="mono">${cp.hits}/${cp.pairCount}</span>
          </div>
        </div>`;
      })
      .join("")}
  </div>`;
}

function renderScatterSvg(observations: WeekendGapObservation[]): string {
  const pts = observations.filter((o) => o.dataStatus === "complete" && o.issuer === "xStocks");
  const w = 680;
  const h = 304;
  const padL = 56;
  const padR = 22;
  const padT = 22;
  const padB = 58;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const maxAbs = Math.max(
    0.04,
    ...pts.map((p) => Math.max(Math.abs(p.impliedGapPct), Math.abs(p.actualGapPct)))
  );
  const bound = Math.min(0.14, Math.ceil(maxAbs * 100) / 100 + 0.005);

  const sx = (val: number) =>
    padL + ((Math.max(-bound, Math.min(bound, val)) + bound) / (2 * bound)) * innerW;
  const sy = (val: number) =>
    padT + innerH - ((Math.max(-bound, Math.min(bound, val)) + bound) / (2 * bound)) * innerH;

  const zeroX = sx(0);
  const zeroY = sy(0);

  const dots = pts
    .map((p) => {
      const cx = sx(p.impliedGapPct).toFixed(1);
      const cy = sy(p.actualGapPct).toFixed(1);
      const fill = p.directionHit ? "#126b3d" : "#a62626";
      const title = `${p.symbol} ${p.windowId}: Solana read ${fmtPct(p.impliedGapPct)}, opened ${fmtPct(p.actualGapPct)}`;
      return `<circle cx="${cx}" cy="${cy}" r="4.2" fill="${fill}" fill-opacity="0.78"><title>${escHtml(title)}</title></circle>`;
    })
    .join("");

  const labelStep = `${(bound * 100).toFixed(1)}%`;

  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Solana weekend price move vs Wall Street Monday open scatter plot" style="width:100%;height:auto;display:block;">
    <rect x="${padL}" y="${padT}" width="${innerW}" height="${innerH}" fill="#fbfaf7" stroke="#dad5c9" />
    <line x1="${zeroX.toFixed(1)}" y1="${padT}" x2="${zeroX.toFixed(1)}" y2="${padT + innerH}" stroke="#b9b2a4" stroke-dasharray="3,3" />
    <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${padL + innerW}" y2="${zeroY.toFixed(1)}" stroke="#b9b2a4" stroke-dasharray="3,3" />
    <line x1="${sx(-bound).toFixed(1)}" y1="${sy(-bound).toFixed(1)}" x2="${sx(bound).toFixed(1)}" y2="${sy(bound).toFixed(1)}" stroke="#8a9590" stroke-width="1.5" stroke-dasharray="5,4" />
    ${dots}
    <text x="${padL + 6}" y="${padT + 14}" font-size="11" fill="#525866">Diagonal: Solana matched Monday's exact opening gap</text>
    <text x="${padL}" y="${padT + innerH + 16}" font-size="11" fill="#525866" text-anchor="start">-${labelStep}</text>
    <text x="${zeroX.toFixed(1)}" y="${padT + innerH + 16}" font-size="11" fill="#525866" text-anchor="middle">0%</text>
    <text x="${padL + innerW}" y="${padT + innerH + 16}" font-size="11" fill="#525866" text-anchor="end">+${labelStep}</text>
    <text x="${(padL + innerW / 2).toFixed(1)}" y="${h - 10}" text-anchor="middle" font-size="11" fill="#16181d" font-weight="600">Solana Implied Monday Gap (%)</text>
    <text x="8" y="${padT + 10}" font-size="11" fill="#525866">+${labelStep}</text>
    <text x="14" y="${zeroY + 4}" font-size="11" fill="#525866">0%</text>
    <text x="8" y="${padT + innerH}" font-size="11" fill="#525866">-${labelStep}</text>
    <text x="${w - padR}" y="${padT + innerH - 6}" text-anchor="end" font-size="10" fill="#525866">Data by CoinGecko API</text>
  </svg>`;
}

function renderSparklineSvg(row: LiveTokenTapeRow): string {
  const pts = row.hourlySeries;
  if (pts.length < 2) {
    return `<span class="pill pill-muted">No recent bars</span>`;
  }
  const w = 128;
  const h = 34;
  const prices = pts.map((p) => p.close);
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const span = maxP - minP || 1;
  const coords = pts
    .map((p, i) => {
      const x = ((i / (pts.length - 1)) * (w - 4) + 2).toFixed(1);
      const y = (h - 4 - ((p.close - minP) / span) * (h - 8)).toFixed(1);
      return `${x},${y}`;
    })
    .join(" ");
  const stroke = pts[pts.length - 1].close >= pts[0].close ? "#126b3d" : "#a62626";
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${escHtml(row.symbol)} recent hourly trend">
    <polyline fill="none" stroke="${stroke}" stroke-width="1.8" points="${coords}" />
  </svg>`;
}

export function renderDashboardPage(input: DashboardRenderInput): string {
  const qualifiedPrimary = input.summaries.filter(
    (s) => s.spec.tier === "primary" && s.sampleCount > 0
  );
  const activeCpSummary =
    input.checkpointSummaries.find((c) => c.checkpoint === input.activeCheckpoint) ??
    input.checkpointSummaries[0];

  const sunCp = input.checkpointSummaries.find((c) => c.checkpoint === "sun_pre_futures");
  const monEarlyCp = input.checkpointSummaries.find((c) => c.checkpoint === "mon_pre_market");
  const distinctWeekends =
    monEarlyCp?.distinctWeekends || sunCp?.distinctWeekends || activeCpSummary?.distinctWeekends || 0;

  const heroNarrative =
    sunCp?.hitRate != null && monEarlyCp?.hitRate != null
      ? `Before futures reopened on Sunday evening, Solana pointed the right way ${(sunCp.hitRate * 100).toFixed(0)}% of the time (${sunCp.hits}/${sunCp.pairCount}). By 04:00 ET Monday — before any US pre-market — it was ${(monEarlyCp.hitRate * 100).toFixed(0)}% (${monEarlyCp.hits}/${monEarlyCp.pairCount}).${
          sunCp.avgMissPct != null && sunCp.noChangeGuessMissPct != null && monEarlyCp.avgMissPct != null && monEarlyCp.noChangeGuessMissPct != null && monEarlyCp.noChangeGuessMissPct > 0
            ? ` On Sunday its average miss (${(sunCp.avgMissPct * 100).toFixed(2)}%) is barely better than assuming no change (${(sunCp.noChangeGuessMissPct * 100).toFixed(2)}%); by 04:00 ET it misses ${Math.round((1 - monEarlyCp.avgMissPct / monEarlyCp.noChangeGuessMissPct) * 100)}% less. The weekend price earns its keep overnight, once futures trade.`
            : ""
        }`
      : "Run background sync to populate weekend price-discovery checkpoints across all tracked Solana pools.";

  const sortedSummaries = [...input.summaries].sort((a, b) => {
    if (a.hasMinimumSample !== b.hasMinimumSample) return a.hasMinimumSample ? -1 : 1;
    const edgeA = a.maeEdgePct ?? -999;
    const edgeB = b.maeEdgePct ?? -999;
    return edgeB - edgeA;
  });

  const windowStatusBanner =
    input.live.mode === "weekend_live"
      ? `<div class="banner">
          <div>
            <strong>Weekend Tape LIVE</strong> · Wall Street closed (${escHtml(input.live.window.closeDateEt)} to ${escHtml(input.live.window.openDateEt)}, ${input.live.window.durationHours}h). Tracking live Solana weekend moves now.
          </div>
          <a href="/live" class="btn">Open Live Tape</a>
        </div>`
      : `<div class="banner">
          <div>
            <strong>Next weekend window opens Fri 16:00 ET</strong> (${escHtml(input.live.window.closeDateEt)} to ${escHtml(input.live.window.openDateEt)}, ${input.live.window.durationHours}h${input.live.window.isEarlyClose ? ", 13:00 ET early close" : ""}).
          </div>
          <span class="metric-sub">${input.lastSync ? `Updated ${escHtml(formatHumanUtc(input.lastSync.finishedAt))}` : "Awaiting scheduled sync"}</span>
        </div>`;

  const emptyStateNotice =
    (activeCpSummary?.pairCount ?? 0) === 0
      ? `<div class="banner banner-warn">
          <div>
            <strong>Waiting for data:</strong> no completed weekend snapshots stored yet for this checkpoint. Scheduled cron sync runs every 15 minutes.
          </div>
        </div>`
      : "";

  const cpTabsHtml = `<div class="tabs" role="tablist" aria-label="Leaderboard checkpoint selector">
    ${CHECKPOINT_IDS.map((cp) => {
      const isCurrent = cp === input.activeCheckpoint;
      return `<a href="/?checkpoint=${cp}" class="tab-link${isCurrent ? " active" : ""}"${isCurrent ? ' aria-current="page"' : ""}>${escHtml(SHORT_CP_NAMES[cp])} · ${escHtml(SHORT_CP_SUBS[cp])}</a>`;
    }).join("")}
  </div>`;

  const leaderboardRows = sortedSummaries
    .map((s) => {
      const diffClass =
        s.maeEdgePct == null ? "" : s.maeEdgePct > 0 ? "pos" : s.maeEdgePct < 0 ? "neg" : "";
      const sampleBadge =
        s.sampleCount === 0
          ? `<span class="pill pill-muted">0 wknds</span>`
          : s.hasMinimumSample
            ? `<span class="pill pill-good">${s.sampleCount} wknds</span>`
            : `<span class="pill pill-warn">Low n=${s.sampleCount} (&lt;4)</span>`;
      const liqWarnBadge =
        s.lowLiquidityRate && s.lowLiquidityRate > 0.2
          ? ` <span class="pill pill-warn">Thin Pool</span>`
          : "";
      const unreliable =
        !isPoolReserveTrustworthy(s.latestLiquidityUsd) ||
        (s.avgFridayPremiumPct != null && !isBasisPlausible(s.avgFridayPremiumPct));

      return `<tr>
        <td><a href="/stocks/${encodeURIComponent(s.symbol)}" class="mono" style="font-weight:700;">${escHtml(s.symbol)}</a> <span class="metric-sub">${escHtml(s.underlying)}</span></td>
        <td>${escHtml(s.issuer)}${liqWarnBadge}</td>
        <td class="num">${s.latestLiquidityUsd != null ? fmtUsd(s.latestLiquidityUsd, true) : '<span class="metric-sub">Not reported</span>'}</td>
        <td>${sampleBadge}</td>
        ${
          unreliable
            ? `<td colspan="4" class="metric-sub" style="text-align:center;">No reliable pool price</td>`
            : `<td class="num">${fmtPct(s.directionHitRate, 1, false)}</td>
        <td class="num">${fmtPct(s.impliedMaePct, 2, false)}</td>
        <td class="num">${fmtPct(s.zeroBaselineMaePct, 2, false)}</td>
        <td class="num ${diffClass}">${fmtPp(s.maeEdgePct, 2, true)}</td>`
        }
      </tr>`;
    })
    .join("");

  const activeSavings =
    activeCpSummary?.noChangeGuessMissPct != null && activeCpSummary.avgMissPct != null
      ? activeCpSummary.noChangeGuessMissPct - activeCpSummary.avgMissPct
      : null;

  const bodyHtml = `
    <h1>Wall Street closes for the weekend. Its stocks keep trading on Solana.</h1>
    <p class="lead">
      Weekend Tape shows how much of Monday's opening gap you could already see on Solana — and when. Every read stops before the selected US session boundary and is judged against Wall Street's Monday open across ${qualifiedPrimary.length} liquid pools.
    </p>
    ${renderHourByHourSection(input.curve ?? null)}
    ${windowStatusBanner}
    ${emptyStateNotice}

    <h2>When Did Solana Know?</h2>
    <p class="lead" style="margin-bottom:12px;">
      <strong>${escHtml(heroNarrative)}</strong>
    </p>
    <div class="chart-box">
      ${renderWhenDidSolanaKnowSvg(input.checkpointSummaries)}
      <div class="chart-caption">
        <span><strong>Weekends are shared across stocks, so treat this as ${distinctWeekends} weekends, not ${activeCpSummary?.pairCount ?? 0} tests.</strong></span>
        <span>Wilson 95% confidence intervals shown · Data by CoinGecko API</span>
      </div>
      <p class="metric-sub" style="margin:8px 0 0;">Reading definition: the checkpoint bars and text above use a 4-hour VWAP ending strictly at Mon 04:00 ET across pools with volume in that window (${monEarlyCp?.distinctWeekends ?? distinctWeekends} weekends · ${monEarlyCp?.pairCount ?? 0} readings); the hour-by-hour curve above uses one price instead: the close of the hourly candle that ended at 04:00 ET.</p>
    </div>

    <section aria-label="Selected checkpoint summary" class="grid-cards">
      <div class="card">
        <div class="metric-label">${escHtml(SHORT_CP_NAMES[input.activeCheckpoint])} Direction Right</div>
        <div class="metric-val">${fmtPct(activeCpSummary?.hitRate, 1, false)}</div>
        <div class="metric-sub" title="How often Solana moved the same direction as Wall Street's Monday open">${activeCpSummary?.hits ?? 0}/${activeCpSummary?.pairCount ?? 0} across ${activeCpSummary?.distinctWeekends ?? 0} shared weekends${activeCpSummary?.wilson95 ? ` (95% CI ${(activeCpSummary.wilson95.low * 100).toFixed(0)}–${(activeCpSummary.wilson95.high * 100).toFixed(0)}%)` : ""}</div>
      </div>
      <div class="card">
        <div class="metric-label">Solana Average Miss</div>
        <div class="metric-val">${fmtPct(activeCpSummary?.avgMissPct, 2, false)}</div>
        <div class="metric-sub" title="Average gap miss between Solana's price at this checkpoint and Wall Street's Monday open">Average distance from Monday's opening gap</div>
      </div>
      <div class="card">
        <div class="metric-label">"No Change" Guess Miss</div>
        <div class="metric-val">${fmtPct(activeCpSummary?.noChangeGuessMissPct, 2, false)}</div>
        <div class="metric-sub" title="Average error if you guessed 0% Monday gap every week">How far off a naive "no change" guess is</div>
      </div>
      <div class="card">
        <div class="metric-label">Better Than Guessing "No Change" By</div>
        <div class="metric-val ${activeSavings !== null && activeSavings > 0 ? "pos" : ""}">${fmtPp(activeSavings, 2, true)}</div>
        <div class="metric-sub" title="Positive means Solana beats guessing 0% Monday change">Error saved vs. guessing 0%, in percentage points (pp)</div>
      </div>
    </section>

    <h2>Accuracy Leaderboard by Token (${escHtml(SHORT_CP_NAMES[input.activeCheckpoint])})</h2>
    <p class="metric-sub" style="margin-bottom:8px;">
      Pick a reading time to test whether Solana knew before CME equity futures reopened (Sun 18:00 ET) or before US pre-market began (Mon 04:00 ET). Tokens with fewer than 4 completed weekends stay out of the top tier.
    </p>
    ${cpTabsHtml}
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Token</th>
            <th>Issuer</th>
            <th class="num" title="Current USD pool reserves from CoinGecko">Pool Depth</th>
            <th title="Number of completed weekends measured">Sample</th>
            <th class="num" title="How often Solana pointed the same way as Monday's US open">Direction Right</th>
            <th class="num" title="Average gap error vs Wall Street's Monday open">Solana Avg Miss</th>
            <th class="num" title="Average gap error if guessing 0% every week">"No Change" Miss</th>
            <th class="num" title="How much closer Solana is than guessing no change, in percentage points">Better Than "No Change" By (pp)</th>
          </tr>
        </thead>
        <tbody>
          ${leaderboardRows}
        </tbody>
      </table>
    </div>

    <h2>Weekend Moves vs. Monday Opening Gaps (${escHtml(SHORT_CP_NAMES[input.activeCheckpoint])})</h2>
    <div class="chart-box">
      ${renderScatterSvg(input.observations)}
      <div class="chart-caption">
        <span>Green dot = right direction · Red dot = wrong direction · Hover a dot to inspect exact weekend gap</span>
        <span>Zero lookahead past ${escHtml(SHORT_CP_NAMES[input.activeCheckpoint])} · Data by CoinGecko API</span>
      </div>
    </div>
  `;

  return renderPageShell({
    title: "Leaderboard",
    activeNav: "home",
    bodyHtml,
    ogImageUrl: input.latestNoteWindowId
      ? `/notes/${encodeURIComponent(input.latestNoteWindowId)}/card.png`
      : null,
    ogDescription: heroNarrative,
    origin: input.origin,
  });
}

export function renderLiveTapePage(live: LiveTapeSnapshot): string {
  const modePill =
    live.mode === "weekend_live"
      ? `<span class="pill pill-good">WEEKEND TAPE LIVE</span>`
      : `<span class="pill pill-muted">WEEKDAY · WEEKEND WINDOW CLOSED</span>`;

  const outsideBanner =
    live.mode === "open_market"
      ? `<div class="banner">
          <div>
            <strong>Next weekend window opens Fri 16:00 ET</strong> (${escHtml(formatHumanDay(live.window.closeDateEt))} to ${escHtml(formatHumanDay(live.window.openDateEt))}, ${live.window.durationHours}h). ${live.lastCompletedWindowId ? `Below: last weekend, ${escHtml(formatWindowId(live.lastCompletedWindowId))}.` : "Latest market prices are shown below."}
          </div>
          <span class="metric-sub">Data by CoinGecko API</span>
        </div>`
      : `<div class="banner">
          <div>
            Solana implied gaps adjust live pool prices for Friday's closing basis. Pools under \$200K depth show a <strong>Low Liquidity Warning</strong>; deeper pools with under \$10K traded since Friday's close show <strong>Thin weekend trading</strong>, as they all do in the window's first hours.
          </div>
          <span class="metric-sub">Data by CoinGecko API</span>
        </div>`;

  const lastCompletedRows = live.lastCompletedObservations
    .filter(
      (g) =>
        g.checkpoint === "mon_pre_market" &&
        g.dataStatus === "complete" &&
        isBasisPlausible(g.fridayPremiumPct)
    )
    .slice(0, 9);

  const lastWeekendSection =
    live.mode === "open_market" && lastCompletedRows.length > 0
      ? `<h2>Last weekend: ${escHtml(formatWindowId(live.lastCompletedWindowId))}, read at Mon 04:00 ET</h2>
         <div class="table-wrap">
           <table>
             <thead>
               <tr>
                 <th>Token</th>
                 <th class="num">Fri Close</th>
                 <th class="num">Mon 04:00 Implied</th>
                 <th class="num">Wall St Open</th>
                 <th class="num">Miss</th>
                 <th class="num">Weekend Vol</th>
                 <th>Direction</th>
               </tr>
             </thead>
             <tbody>
               ${lastCompletedRows
                 .map(
                   (g) => `<tr>
                     <td><a href="/stocks/${encodeURIComponent(g.symbol)}" class="mono" style="font-weight:700;">${escHtml(g.symbol)}</a></td>
                     <td class="num">${fmtUsd(g.stockClosePrice)}</td>
                     <td class="num ${g.impliedGapPct >= 0 ? "pos" : "neg"}">${fmtPct(g.impliedGapPct)}</td>
                     <td class="num ${g.actualGapPct >= 0 ? "pos" : "neg"}">${fmtPct(g.actualGapPct)}</td>
                     <td class="num">${fmtPct(g.absErrorPct, 2, false)}</td>
                     <td class="num">${fmtUsd(g.weekendVolumeUsd, true)}</td>
                     <td>${g.directionHit ? '<span class="pill pill-good">RIGHT</span>' : '<span class="pill pill-bad">MISS</span>'}</td>
                   </tr>`
                 )
                 .join("")}
             </tbody>
           </table>
         </div>`
      : "";

  const rowsHtml = live.rows
    .map((r) => {
      const gapClass =
        r.liveImpliedGapPct == null ? "" : r.liveImpliedGapPct >= 0 ? "pos" : "neg";
      const warnBadge = !r.priceReliable
        ? `<span class="pill pill-warn" title="${escHtml(r.priceFlagReason ?? "Pool reserve too small or basis beyond ±20%")}">Low Liquidity Warning</span>`
        : r.liquidityUsd === null || r.liquidityUsd < LOW_LIQUIDITY_USD_THRESHOLD
          ? `<span class="pill pill-warn">Low Liquidity Warning</span>`
          : r.lowLiquidityWarning
            ? // Deep pool, little traded since Friday's close (always true in the window's first hours).
              `<span class="pill pill-warn" title="${escHtml(`${fmtUsd(r.weekendVolumeUsd)} traded since Friday's close`)}">Thin weekend trading</span>`
            : `<span class="pill pill-good">Liquid</span>`;
      const priceAndBasisCells = r.priceReliable
        ? `<td class="num">${fmtUsd(r.tokenPriceUsd)}</td>
        <td class="num">${fmtPct(r.fridayPremiumPct, 2, true)}</td>
        <td class="num">${fmtUsd(r.liveImpliedOpen)}</td>
        <td class="num ${gapClass}">${fmtPct(r.liveImpliedGapPct, 2, true)}</td>`
        : `<td colspan="4" class="metric-sub" style="text-align:left;" title="${escHtml(r.priceFlagReason ?? "")}">No reliable pool price</td>`;
      return `<tr>
        <td><a href="/stocks/${encodeURIComponent(r.symbol)}" class="mono" style="font-weight:700;">${escHtml(r.symbol)}</a> <span class="metric-sub">${escHtml(r.issuer)}</span></td>
        <td class="num">${fmtUsd(r.lastStockClose)}</td>
        ${priceAndBasisCells}
        <td class="num">${fmtUsd(r.weekendVolumeUsd, true)}</td>
        <td class="num">${r.liquidityUsd != null ? fmtUsd(r.liquidityUsd, true) : '<span class="metric-sub">Not reported</span>'}</td>
        <td>${warnBadge}</td>
        <td>${renderSparklineSvg(r)}</td>
      </tr>`;
    })
    .join("");

  const emptyWarning =
    live.rows.every((r) => r.tokenPriceUsd === null)
      ? `<div class="banner banner-warn"><div><strong>Waiting for initial sync:</strong> no live token prices loaded in store yet. Cron updates run every 15 minutes.</div></div>`
      : "";

  const bodyHtml = `
    <div>
      <h1>Live Weekend Tape</h1>
      <p class="lead">
        ${modePill} · ${live.mode === "open_market" ? "Next weekend" : "This weekend"}: ${escHtml(formatHumanDay(live.window.closeDateEt))} to ${escHtml(formatHumanDay(live.window.openDateEt))} (${live.window.durationHours}h). Updated ${escHtml(formatHumanUtc(live.nowUtcIso))}.
      </p>
    </div>

    ${emptyWarning}
    ${outsideBanner}
    ${lastWeekendSection}

    <h2>Current Solana Pool Prices &amp; Basis</h2>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Token</th>
            <th class="num">Last US Close</th>
            <th class="num">Solana Price</th>
            <th class="num">Fri Basis</th>
            <th class="num">Implied Open</th>
            <th class="num">Implied Gap</th>
            <th class="num">Wkd Vol</th>
            <th class="num">Pool Depth</th>
            <th>Liquidity Check</th>
            <th>48h Trend</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
    </div>
  `;

  return renderPageShell({
    title: "Live Weekend Tape",
    activeNav: "live",
    bodyHtml,
  });
}

/** Improvement over the no-change guess at a lead (hours before Monday's open), as a share. */
function curveGain(curve: HourlyCurve, h: number): number | null {
  const p = curve.points.find((x) => x.hoursBeforeOpen === h);
  return p && p.noChangeMissPct > 0 ? 1 - p.avgMissPct / p.noChangeMissPct : null;
}

export function renderHourByHourSection(curve: HourlyCurve | null): string {
  if (!curve || curve.points.length < 10) return "";
  const pct = (x: number | null) => (x == null ? "–" : `${Math.round(x * 100)}%`);
  // Leads in whole hours: Sun 18:00 ET is 15.5 h before Mon 09:30 ET; the bucket 15 is the first
  // full hour after futures reopen. Mon 04:00 ET is 5.5 h before; the bucket 5 is the first after it.
  const friToSun = curve.points.filter((p) => p.hoursBeforeOpen >= 16);
  const maxFlat = Math.max(...friToSun.map((p) => Math.abs(1 - p.avgMissPct / p.noChangeMissPct)));
  const sentence = `From Friday's close until CME futures reopen on Sunday at 18:00 ET, Solana's weekend price misses Monday's open by as much as simply assuming nothing changes (within ${Math.round(maxFlat * 100)}% either way, every hour). Once futures trade it starts to learn: by 04:00 ET Monday it misses ${pct(curveGain(curve, 5))} less, and in the last hour before the open ${pct(curveGain(curve, 0))} less.`;
  return `<section class="card" aria-labelledby="hbh-h" style="margin:18px 0;">
      <h2 id="hbh-h" style="margin-top:0;">What Solana knows, hour by hour</h2>
      <p class="lead" style="margin-bottom:10px;"><strong>${escHtml(sentence)}</strong></p>
      <div class="chart-box">
        ${renderHourByHourSvg(curve)}
        <div class="chart-caption">
          <span>${curve.weekends} weekends · ${curve.pairs} weekend × stock readings (xStocks pools) · each hour uses only candles finished by that hour</span>
          <span><a href="/api/curve">Data (JSON)</a> · Data by CoinGecko API</span>
        </div>
        <p class="metric-sub" style="margin:8px 0 0;">Reading definition: at each hour the curve uses one price, the close of the last hourly candle finished by then (at 04:00 ET, the candle that ended at 04:00 ET; ${curve.weekends} weekends · ${curve.pairs} readings). The checkpoint summary below uses the volume-weighted average over the 4 hours ending at 04:00 ET, on pools that traded in that window, so its figure differs slightly.</p>
      </div>
      ${renderRobustnessTable(curve)}
    </section>`;
}

const LEAD_LABELS: Record<number, string> = {
  45: "Saturday 12:00 ET",
  21: "Sunday 12:00 ET, before futures",
  5: "Monday 04:00 ET",
  0: "Monday 09:00 ET, last hour",
};

/** "Is it luck?": the gain at four moments with a 95% range from resampling whole weekends. */
export function renderRobustnessTable(curve: HourlyCurve): string {
  const rows = curve.robustness ?? [];
  if (rows.length === 0) return "";
  const pct = (x: number | null) => {
    if (x == null) return "–";
    const v = Math.round(x * 100);
    return `${v < 0 ? "−" : ""}${Math.abs(v)}%`;
  };
  const verdict = (r: { gainLow: number; gainHigh: number }) =>
    r.gainLow > 0 ? "<strong>Real</strong>" : r.gainHigh < 0 ? "Worse than no change" : "Same as no change";
  const body = rows
    .map(
      (r) =>
        `<tr><td>${escHtml(LEAD_LABELS[r.hoursBeforeOpen] ?? `${r.hoursBeforeOpen} h before the open`)}</td><td class="num"><strong>${pct(r.gain)}</strong></td><td class="num">${pct(r.gainLow)} to ${pct(r.gainHigh)}</td><td class="num">${r.weekendsBetter} of ${r.weekends}</td><td class="num">${pct(r.earlierHalfGain)} · ${pct(r.laterHalfGain)}</td><td>${verdict(r)}</td></tr>`
    )
    .join("");
  return `<div class="robust" style="margin-top:14px;">
        <h3 style="margin:0 0 4px;font-size:1rem;">Is it luck?</h3>
        <p class="muted" style="margin:0 0 8px;">Smaller miss than "nothing changes", with a 95% range from 2,000 resamples of whole weekends (stocks on the same weekend move together, so they are never split). "Real" means even the low end of the range is a smaller miss. The halves column repeats the test on the earlier and the later half of the weekends: a pattern that only fit the past would fade in the later half.</p>
        <div class="tbl-scroll"><table class="robust-table">
          <tr><th>Reading taken</th><th>Smaller miss</th><th>95% range</th><th>Weekends it did better</th><th>Earlier half · later half</th><th></th></tr>
          ${body}
        </table></div>
      </div>`;
}

export function renderHourByHourSvg(curve: HourlyCurve): string {
  const w = 760;
  const h = 324;
  const padL = 52;
  const padR = 16;
  const padT = 36;
  const padB = 46;
  const iw = w - padL - padR;
  const ih = h - padT - padB;
  const maxLead = Math.max(...curve.points.map((p) => p.hoursBeforeOpen));
  const maxY = Math.max(...curve.points.map((p) => Math.max(p.avgMissPct, p.noChangeMissPct))) * 1.18;
  const sx = (lead: number) => padL + ((maxLead - lead) / maxLead) * iw;
  const sy = (v: number) => padT + ih - (v / maxY) * ih;
  const line = (key: "avgMissPct" | "noChangeMissPct") =>
    curve.points.map((p) => `${sx(p.hoursBeforeOpen).toFixed(1)},${sy(p[key]).toFixed(1)}`).join(" ");
  const cmeLead = 15.5;
  const xCme = sx(cmeLead);
  const xMon4 = sx(5.5);
  const friToSun = curve.points.filter((p) => p.hoursBeforeOpen >= 16 && p.noChangeMissPct > 0);
  const maxFlat =
    friToSun.length > 0
      ? Math.max(...friToSun.map((p) => Math.abs(1 - p.avgMissPct / p.noChangeMissPct)))
      : null;
  const leftZoneLabel =
    maxFlat != null ? `Before futures: within ±${Math.round(maxFlat * 100)}% of "no change"` : "";
  const gMon4 = curveGain(curve, 5);
  const gOpen = curveGain(curve, 0);
  // "32% smaller miss than the no-change guess": the same reading as the table under the chart.
  const missVsNoChange = (g: number) => {
    const pctVal = Math.round(g * 100);
    if (pctVal === 0) return "same miss as no change";
    return pctVal > 0 ? `${pctVal}% smaller miss` : `${Math.abs(pctVal)}% larger miss`;
  };
  const rightZoneLabel =
    gMon4 != null
      ? `By 04:00 ET: ${missVsNoChange(gMon4)}`
      : gOpen != null
        ? `At the open: ${missVsNoChange(gOpen)}`
        : "";
  const yTicks = [0, 0.5, 1, 1.5].filter((t) => t / 100 <= maxY).map((t) => {
    const y = sy(t / 100);
    return `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + iw}" y2="${y.toFixed(1)}" stroke="#ece8df" />
    <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" font-size="11" fill="#525866" text-anchor="end">${t}%</text>`;
  }).join("");
  const xLabels: Array<[number, string]> = [[65.5, "Fri 16:00"], [41.5, "Sat 16:00"], [17.5, "Sun 16:00"], [0, "Mon 09:30"]];
  const xTicks = xLabels
    .filter(([lead]) => lead <= maxLead + 0.5)
    .map(([lead, label]) => `<text x="${sx(Math.min(lead, maxLead)).toFixed(1)}" y="${padT + ih + 18}" font-size="11" fill="#525866" text-anchor="${lead === 0 ? "end" : lead >= maxLead ? "start" : "middle"}">${label} ET</text>`)
    .join("");
  const cmeVisible = cmeLead <= maxLead;
  const postFuturesBand = cmeVisible
    ? `<rect x="${xCme.toFixed(1)}" y="${padT}" width="${(padL + iw - xCme).toFixed(1)}" height="${ih}" fill="#e7f3ef" fill-opacity="0.45" />`
    : "";
  const cmeMarker = cmeVisible
    ? `<line x1="${xCme.toFixed(1)}" y1="${padT}" x2="${xCme.toFixed(1)}" y2="${padT + ih}" stroke="#6c757d" stroke-width="1.4" stroke-dasharray="5,4" />
    <text x="${Math.min(xCme, padL + iw - 110).toFixed(1)}" y="${padT - 10}" font-size="11" font-weight="700" fill="#16181d" text-anchor="middle">CME futures reopen (Sun 18:00 ET)</text>`
    : "";
  const zoneLabels = cmeVisible
    ? `${leftZoneLabel ? `<text x="${((padL + xCme) / 2).toFixed(1)}" y="${padT + 15}" font-size="10.5" font-weight="600" fill="#525866" text-anchor="middle">${escHtml(leftZoneLabel)}</text>` : ""}
    ${rightZoneLabel ? `<text x="${(padL + iw - 6).toFixed(1)}" y="${padT + 15}" font-size="10.5" font-weight="700" fill="#0f5c4d" text-anchor="end">${escHtml(rightZoneLabel)}</text>` : ""}`
    : "";
  const mon4Marker =
    5.5 <= maxLead
      ? `<line x1="${xMon4.toFixed(1)}" y1="${padT}" x2="${xMon4.toFixed(1)}" y2="${padT + ih}" stroke="#8a9590" stroke-dasharray="4,4" />
    <text x="${(xMon4 - 4).toFixed(1)}" y="${padT + 31}" font-size="10.5" fill="#3b4250" text-anchor="end">04:00 ET</text>`
      : "";
  return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Average miss of Solana's weekend price against Monday's open, hour by hour, next to the no-change guess">
    <rect x="${padL}" y="${padT}" width="${iw}" height="${ih}" fill="#fbfaf7" stroke="#dad5c9" />
    ${postFuturesBand}
    ${yTicks}
    ${cmeMarker}
    ${mon4Marker}
    ${zoneLabels}
    <polyline fill="none" stroke="#9aa0aa" stroke-width="2" stroke-dasharray="6,4" points="${line("noChangeMissPct")}" />
    <polyline fill="none" stroke="#0f5c4d" stroke-width="2.6" points="${line("avgMissPct")}" />
    ${xTicks}
    <text x="${padL + 8}" y="${padT + ih - 10}" font-size="11" fill="#0f5c4d" font-weight="600">Solana's weekend price</text>
    <text x="${padL + 8}" y="${(sy(curve.points[0].noChangeMissPct) - 8).toFixed(1)}" font-size="11" fill="#6b7280">"Nothing changes" guess</text>
    <text x="14" y="${padT + ih / 2}" font-size="11" fill="#16181d" font-weight="600" transform="rotate(-90 14 ${padT + ih / 2})" text-anchor="middle">Avg miss vs Monday open</text>
    <text x="${padL + iw / 2}" y="${h - 6}" font-size="11" fill="#16181d" font-weight="600" text-anchor="middle">Weekend time (ET)</text>
  </svg>`;
}
