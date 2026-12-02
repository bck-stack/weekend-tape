import {
  CHECKPOINT_IDS,
  type CheckpointId,
  type CheckpointSummary,
  type TokenAccuracySummary,
  type WeekendGapObservation,
} from "../metrics/engine.js";
import type { LiveTapeSnapshot, LiveTokenTapeRow } from "../sync/backfill.js";
import type { SyncRunRecord } from "../storage/tapeStore.js";
import type { StockTokenSpec } from "../universe/tokens.js";
import { escHtml, fmtPct, fmtUsd, renderPageShell } from "./layout.js";

export interface DashboardRenderInput {
  activeCheckpoint: CheckpointId;
  checkpointSummaries: CheckpointSummary[];
  summaries: Array<TokenAccuracySummary & { spec: StockTokenSpec }>;
  observations: WeekendGapObservation[];
  live: LiveTapeSnapshot;
  lastSync: SyncRunRecord | null;
  latestNoteWindowId: string | null;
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
  mon_pre_open: "Market opens",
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
          : cp.checkpoint === "sun_pre_futures"
            ? "#0f5c4d"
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

  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="When did Solana know checkpoint bar chart" style="width:100%;height:auto;display:block;">
    <rect x="${padL}" y="${padT}" width="${innerW}" height="${chartH}" fill="#fbfaf7" stroke="#dad5c9" />
    <line x1="${padL}" y1="${y50.toFixed(1)}" x2="${w - padR}" y2="${y50.toFixed(1)}" stroke="#8c4b00" stroke-width="1.5" stroke-dasharray="5,4" />
    <text x="${padL + 8}" y="${(y50 - 6).toFixed(1)}" font-size="11" font-weight="650" fill="#8c4b00">50% coin-flip line</text>
    <text x="${padL - 8}" y="${padT + 10}" text-anchor="end" font-size="10.5" fill="#525866">100%</text>
    <text x="${padL - 8}" y="${y50 + 4}" text-anchor="end" font-size="10.5" fill="#525866">50%</text>
    <text x="${padL - 8}" y="${padT + chartH}" text-anchor="end" font-size="10.5" fill="#525866">0%</text>
    ${barItems}
    <text x="${w - padR}" y="${h - 8}" text-anchor="end" font-size="10" fill="#525866">Data by CoinGecko API</text>
  </svg>`;
}

function renderScatterSvg(observations: WeekendGapObservation[]): string {
  const pts = observations.filter((o) => o.dataStatus === "complete" && o.issuer === "xStocks");
  const w = 680;
  const h = 280;
  const padL = 56;
  const padR = 22;
  const padT = 22;
  const padB = 38;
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
    <line x1="${sx(-bound).toFixed(1)}" y1="${sy(-bound).toFixed(1)}" x2="${sx(bound).toFixed(1)}" y2="${sy(bound).toFixed(1)}" stroke="#0f5c4d" stroke-width="1.5" stroke-dasharray="5,4" />
    ${dots}
    <text x="${padL + 6}" y="${padT + 14}" font-size="11" fill="#525866">Diagonal: Solana matched Monday's exact opening gap</text>
    <text x="${padL}" y="${h - 10}" font-size="11" fill="#525866">-${labelStep}</text>
    <text x="${(zeroX - 10).toFixed(1)}" y="${h - 10}" font-size="11" fill="#525866">0%</text>
    <text x="${w - padR - 36}" y="${h - 10}" font-size="11" fill="#525866">+${labelStep}</text>
    <text x="${w / 2}" y="${h - 10}" text-anchor="middle" font-size="11" fill="#16181d" font-weight="600">Solana Implied Monday Gap (%)</text>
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
      ? `Before futures reopened on Sunday evening, Solana pointed the right way ${(sunCp.hitRate * 100).toFixed(0)}% of the time (${sunCp.hits}/${sunCp.pairCount}). By 04:00 ET Monday — before any US pre-market — it was ${(monEarlyCp.hitRate * 100).toFixed(0)}% (${monEarlyCp.hits}/${monEarlyCp.pairCount}).`
      : "Run background sync to populate weekend price-discovery checkpoints across all tracked Solana pools.";

  const sortedSummaries = [...input.summaries].sort((a, b) => {
    if (a.hasMinimumSample !== b.hasMinimumSample) return a.hasMinimumSample ? -1 : 1;
    const edgeA = a.maeEdgePct ?? -999;
    const edgeB = b.maeEdgePct ?? -999;
    return edgeB - edgeA;
  });

  const issuerPairs = ["TSLA", "NVDA"].map((underlying) => {
    const xstocks = input.summaries.find((s) => s.underlying === underlying && s.issuer === "xStocks");
    const ondo = input.summaries.find((s) => s.underlying === underlying && s.issuer === "Ondo");
    return { underlying, xstocks, ondo };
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
          <span class="metric-sub">${input.lastSync ? `Updated ${escHtml(input.lastSync.finishedAt.slice(0, 16))}Z via cron` : "Awaiting scheduled sync"}</span>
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

      return `<tr>
        <td><a href="/stocks/${encodeURIComponent(s.symbol)}" class="mono" style="font-weight:700;">${escHtml(s.symbol)}</a> <span class="metric-sub">${escHtml(s.underlying)}</span></td>
        <td>${escHtml(s.issuer)}${liqWarnBadge}</td>
        <td class="num">${fmtUsd(s.latestLiquidityUsd, true)}</td>
        <td>${sampleBadge}</td>
        <td class="num">${fmtPct(s.directionHitRate, 1, false)}</td>
        <td class="num">${fmtPct(s.impliedMaePct, 2, false)}</td>
        <td class="num">${fmtPct(s.zeroBaselineMaePct, 2, false)}</td>
        <td class="num ${diffClass}">${fmtPct(s.maeEdgePct, 2, true)}</td>
      </tr>`;
    })
    .join("");

  const issuerRows = issuerPairs
    .flatMap((pair) => [pair.xstocks, pair.ondo])
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
    .map((s) => {
      const diffClass = s.maeEdgePct == null ? "" : s.maeEdgePct > 0 ? "pos" : "neg";
      return `<tr>
        <td><a href="/stocks/${encodeURIComponent(s.symbol)}" class="mono" style="font-weight:700;">${escHtml(s.symbol)}</a></td>
        <td>${escHtml(s.underlying)}</td>
        <td>${escHtml(s.issuer)} (${escHtml(s.spec.dexId)})</td>
        <td class="num">${fmtUsd(s.latestLiquidityUsd, true)}</td>
        <td class="num">${s.sampleCount}</td>
        <td class="num">${fmtPct(s.directionHitRate, 1, false)}</td>
        <td class="num">${fmtPct(s.impliedMaePct, 2, false)}</td>
        <td class="num">${fmtPct(s.zeroBaselineMaePct, 2, false)}</td>
        <td class="num ${diffClass}">${fmtPct(s.maeEdgePct, 2, true)}</td>
      </tr>`;
    })
    .join("");

  const activeSavings =
    activeCpSummary?.noChangeGuessMissPct != null && activeCpSummary.avgMissPct != null
      ? activeCpSummary.noChangeGuessMissPct - activeCpSummary.avgMissPct
      : null;

  const bodyHtml = `
    <h1>Solana's tokenized stocks price Wall Street's news the moment it exists.</h1>
    <p class="lead">
      Weekend Tape shows how much of Monday's opening gap you could already see on Solana — and when. Every read stops before the selected US session boundary and is judged against Wall Street's Monday open across ${qualifiedPrimary.length} liquid pools.
    </p>
    ${windowStatusBanner}
    ${emptyStateNotice}

    <h2>When Did Solana Know?</h2>
    <p class="lead" style="margin-bottom:12px;">
      <strong>${escHtml(heroNarrative)}</strong>
    </p>
    <div class="chart-box">
      ${renderWhenDidSolanaKnowSvg(input.checkpointSummaries)}
      <div class="chart-caption">
        <span><strong>Weekends are shared across stocks, so treat this as ${distinctWeekends} weekends, not ${activeCpSummary?.pairCount ?? 0} tests.</strong> (${distinctWeekends} weekends tracked across 9 liquid stocks)</span>
        <span>Wilson 95% confidence intervals shown · Data by CoinGecko API</span>
      </div>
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
        <div class="metric-val ${activeSavings !== null && activeSavings > 0 ? "pos" : ""}">${fmtPct(activeSavings, 2, true)}</div>
        <div class="metric-sub" title="Positive means Solana beats guessing 0% Monday change">Error saved compared with guessing 0%</div>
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
            <th class="num" title="How much closer Solana is than guessing no change">Better Than "No Change" By</th>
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

    <h2>Cross-Issuer Comparison (Raydium AMM vs. Manifest CLOB)</h2>
    <p class="metric-sub" style="margin-bottom:10px;">
      Comparing deep xStocks pools on Raydium against thin Ondo pools on Manifest for TSLA and NVDA shows how liquidity governs weekend price discovery.
    </p>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Token</th>
            <th>Stock</th>
            <th>Issuer / Venue</th>
            <th class="num">Pool Depth</th>
            <th class="num">Weekends</th>
            <th class="num">Direction Right</th>
            <th class="num">Solana Avg Miss</th>
            <th class="num">"No Change" Miss</th>
            <th class="num">Better Than "No Change" By</th>
          </tr>
        </thead>
        <tbody>
          ${issuerRows}
        </tbody>
      </table>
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
  });
}

export function renderLiveTapePage(live: LiveTapeSnapshot): string {
  const modePill =
    live.mode === "weekend_live"
      ? `<span class="pill pill-good">WEEKEND TAPE LIVE</span>`
      : `<span class="pill pill-muted">US EQUITY SESSION OPEN</span>`;

  const outsideBanner =
    live.mode === "open_market"
      ? `<div class="banner">
          <div>
            <strong>Next weekend window opens Fri 16:00 ET</strong> (${escHtml(live.window.closeDateEt)} to ${escHtml(live.window.openDateEt)}, ${live.window.durationHours}h) — ${live.lastCompletedWindowId ? `here is last weekend (${escHtml(live.lastCompletedWindowId)}).` : "latest market prices shown below."}
          </div>
          <span class="metric-sub">Data by CoinGecko API</span>
        </div>`
      : `<div class="banner">
          <div>
            Solana implied gaps adjust live pool prices for Friday's closing basis. Pools under \$200K depth or \$10K weekend turnover show a <strong>Low Liquidity Warning</strong>.
          </div>
          <span class="metric-sub">Data by CoinGecko API</span>
        </div>`;

  const lastCompletedRows = live.lastCompletedObservations
    .filter((g) => g.checkpoint === "mon_pre_market" && g.dataStatus === "complete")
    .slice(0, 9);

  const lastWeekendSection =
    live.mode === "open_market" && lastCompletedRows.length > 0
      ? `<h2>Last Weekend Recap (${escHtml(live.lastCompletedWindowId)} · Mon 04:00 ET Read)</h2>
         <div class="table-wrap">
           <table>
             <thead>
               <tr>
                 <th>Token</th>
                 <th class="num">Fri Close</th>
                 <th class="num">Mon 04:00 Implied</th>
                 <th class="num">Wall St Open</th>
                 <th class="num">Average Miss</th>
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
      const warnBadge = r.lowLiquidityWarning
        ? `<span class="pill pill-warn">Low Liquidity Warning</span>`
        : `<span class="pill pill-good">Liquid</span>`;
      return `<tr>
        <td><a href="/stocks/${encodeURIComponent(r.symbol)}" class="mono" style="font-weight:700;">${escHtml(r.symbol)}</a> <span class="metric-sub">${escHtml(r.issuer)}</span></td>
        <td class="num">${fmtUsd(r.lastStockClose)}</td>
        <td class="num">${fmtUsd(r.tokenPriceUsd)}</td>
        <td class="num">${fmtPct(r.fridayPremiumPct, 2, true)}</td>
        <td class="num">${fmtUsd(r.liveImpliedOpen)}</td>
        <td class="num ${gapClass}">${fmtPct(r.liveImpliedGapPct, 2, true)}</td>
        <td class="num">${fmtUsd(r.weekendVolumeUsd, true)}</td>
        <td class="num">${fmtUsd(r.liquidityUsd, true)}</td>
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
        ${modePill} · Upcoming/Current Window: <span class="mono">${escHtml(live.window.closeDateEt)}</span> to <span class="mono">${escHtml(live.window.openDateEt)}</span> (${live.window.durationHours}h). Snapshot: <span class="mono">${escHtml(live.nowUtcIso.slice(0, 19))}Z</span>.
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
