import type { TokenAccuracySummary, WeekendGapObservation } from "../metrics/engine.js";
import type { LiveTapeSnapshot, LiveTokenTapeRow } from "../sync/backfill.js";
import type { SyncRunRecord } from "../storage/tapeStore.js";
import type { StockTokenSpec } from "../universe/tokens.js";
import { escHtml, fmtNum, fmtPct, fmtUsd, renderPageShell } from "./layout.js";

export interface DashboardRenderInput {
  summaries: Array<TokenAccuracySummary & { spec: StockTokenSpec }>;
  observations: WeekendGapObservation[];
  live: LiveTapeSnapshot;
  lastSync: SyncRunRecord | null;
}

function renderScatterSvg(observations: WeekendGapObservation[]): string {
  const pts = observations.filter((o) => o.dataStatus === "complete" && o.issuer === "xStocks");
  const w = 680;
  const h = 290;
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

  const sx = (val: number) => padL + ((Math.max(-bound, Math.min(bound, val)) + bound) / (2 * bound)) * innerW;
  const sy = (val: number) => padT + innerH - ((Math.max(-bound, Math.min(bound, val)) + bound) / (2 * bound)) * innerH;

  const zeroX = sx(0);
  const zeroY = sy(0);

  const dots = pts
    .map((p) => {
      const cx = sx(p.impliedGapPct).toFixed(1);
      const cy = sy(p.actualGapPct).toFixed(1);
      const fill = p.directionHit ? "#126b3d" : "#a62626";
      const title = `${p.symbol} ${p.windowId}: implied ${fmtPct(p.impliedGapPct)}, actual ${fmtPct(p.actualGapPct)}`;
      return `<circle cx="${cx}" cy="${cy}" r="4.2" fill="${fill}" fill-opacity="0.78"><title>${escHtml(title)}</title></circle>`;
    })
    .join("");

  const labelStep = `${(bound * 100).toFixed(1)}%`;

  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Implied weekend gap vs actual Monday open gap scatter plot" style="width:100%;height:auto;display:block;">
    <rect x="${padL}" y="${padT}" width="${innerW}" height="${innerH}" fill="#fbfaf7" stroke="#dad5c9" />
    <line x1="${zeroX.toFixed(1)}" y1="${padT}" x2="${zeroX.toFixed(1)}" y2="${padT + innerH}" stroke="#b9b2a4" stroke-dasharray="3,3" />
    <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${padL + innerW}" y2="${zeroY.toFixed(1)}" stroke="#b9b2a4" stroke-dasharray="3,3" />
    <line x1="${sx(-bound).toFixed(1)}" y1="${sy(-bound).toFixed(1)}" x2="${sx(bound).toFixed(1)}" y2="${sy(bound).toFixed(1)}" stroke="#0f5c4d" stroke-width="1.5" stroke-dasharray="5,4" />
    ${dots}
    <text x="${padL + 6}" y="${padT + 14}" font-size="11" fill="#5b616e">45° Parity Line (Implied = Actual)</text>
    <text x="${padL}" y="${h - 10}" font-size="11" fill="#5b616e">-${labelStep}</text>
    <text x="${(zeroX - 10).toFixed(1)}" y="${h - 10}" font-size="11" fill="#5b616e">0%</text>
    <text x="${w - padR - 36}" y="${h - 10}" font-size="11" fill="#5b616e">+${labelStep}</text>
    <text x="${w / 2}" y="${h - 10}" text-anchor="middle" font-size="11" fill="#16181d" font-weight="600">Weekend Implied Gap (%)</text>
    <text x="8" y="${padT + 10}" font-size="11" fill="#5b616e">+${labelStep}</text>
    <text x="14" y="${zeroY + 4}" font-size="11" fill="#5b616e">0%</text>
    <text x="8" y="${padT + innerH}" font-size="11" fill="#5b616e">-${labelStep}</text>
    <text x="${w - padR}" y="${padT + innerH - 6}" text-anchor="end" font-size="10" fill="#5b616e">Data by CoinGecko API</text>
  </svg>`;
}

function renderSparklineSvg(row: LiveTokenTapeRow): string {
  const pts = row.hourlySeries;
  if (pts.length < 2) {
    return `<span class="pill pill-muted">No recent bars</span>`;
  }
  const w = 132;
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
  const completedPrimaryObs = input.observations.filter(
    (o) => o.dataStatus === "complete" && o.issuer === "xStocks"
  );

  const totalSamples = completedPrimaryObs.length;
  const aggHits = completedPrimaryObs.filter((o) => o.directionHit).length;
  const aggHitRate = totalSamples > 0 ? aggHits / totalSamples : null;
  const aggModelMae =
    totalSamples > 0
      ? completedPrimaryObs.reduce((a, o) => a + o.absErrorPct, 0) / totalSamples
      : null;
  const aggZeroMae =
    totalSamples > 0
      ? completedPrimaryObs.reduce((a, o) => a + o.zeroBaselineAbsErrorPct, 0) / totalSamples
      : null;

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
            <strong>Weekend Tape LIVE</strong> · US equities closed (${escHtml(input.live.window.closeDateEt)} -> ${escHtml(input.live.window.openDateEt)}, ${input.live.window.durationHours}h window). Tracking real-time Solana implied gaps.
          </div>
          <a href="/live" class="btn">Open Live Tape</a>
        </div>`
      : `<div class="banner">
          <div>
            <strong>US Market Session / Regular Hours</strong> · Next weekend window: <span class="mono">${escHtml(input.live.window.closeDateEt)} -> ${escHtml(input.live.window.openDateEt)}</span> (${input.live.window.durationHours}h${input.live.window.isEarlyClose ? ", 13:00 ET early close" : ""}).
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <span id="sync-status" class="metric-sub">${input.lastSync ? `Last sync: ${escHtml(input.lastSync.finishedAt.slice(0, 16))}Z` : "Not yet synced"}</span>
            <button id="sync-btn" type="button" class="btn" onclick="triggerSync('sync-btn', 'sync-status', true)">Sync History</button>
          </div>
        </div>`;

  const emptyStateNotice =
    totalSamples === 0
      ? `<div class="banner banner-warn">
          <div>
            <strong>No weekend gap observations stored yet.</strong> Run a backfill to fetch CoinGecko Onchain hourly OHLCV bars and Yahoo Finance US equity sessions into D1.
          </div>
          <button id="empty-sync-btn" type="button" class="btn" onclick="triggerSync('empty-sync-btn', 'sync-status', true)">Run Initial Backfill</button>
        </div>`
      : "";

  const leaderboardRows = sortedSummaries
    .map((s) => {
      const edgeClass =
        s.maeEdgePct == null ? "" : s.maeEdgePct > 0 ? "pos" : s.maeEdgePct < 0 ? "neg" : "";
      const sampleBadge =
        s.sampleCount === 0
          ? `<span class="pill pill-muted">0 wknds</span>`
          : s.hasMinimumSample
            ? `<span class="pill pill-good">${s.sampleCount} wknds</span>`
            : `<span class="pill pill-warn">Low n=${s.sampleCount} (&lt;4)</span>`;
      const liqWarnBadge =
        s.lowLiquidityRate && s.lowLiquidityRate > 0.2
          ? ` <span class="pill pill-warn">Thin Liq</span>`
          : "";

      return `<tr>
        <td><a href="/stocks/${encodeURIComponent(s.symbol)}" class="mono" style="font-weight:700;">${escHtml(s.symbol)}</a> <span class="metric-sub">${escHtml(s.underlying)}</span></td>
        <td>${escHtml(s.issuer)}${liqWarnBadge}</td>
        <td class="num">${fmtUsd(s.latestLiquidityUsd, true)}</td>
        <td>${sampleBadge}</td>
        <td class="num">${fmtPct(s.directionHitRate, 1, false)}</td>
        <td class="num">${fmtPct(s.impliedMaePct, 2, false)}</td>
        <td class="num">${fmtPct(s.zeroBaselineMaePct, 2, false)}</td>
        <td class="num ${edgeClass}">${fmtPct(s.maeEdgePct, 2, true)}</td>
        <td class="num">${fmtNum(s.pearsonR, 2)}</td>
      </tr>`;
    })
    .join("");

  const issuerRows = issuerPairs
    .flatMap((pair) => [pair.xstocks, pair.ondo])
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
    .map((s) => {
      const edgeClass = s.maeEdgePct == null ? "" : s.maeEdgePct > 0 ? "pos" : "neg";
      return `<tr>
        <td><a href="/stocks/${encodeURIComponent(s.symbol)}" class="mono" style="font-weight:700;">${escHtml(s.symbol)}</a></td>
        <td>${escHtml(s.underlying)}</td>
        <td>${escHtml(s.issuer)} (${escHtml(s.spec.dexId)})</td>
        <td class="num">${fmtUsd(s.latestLiquidityUsd, true)}</td>
        <td class="num">${s.sampleCount}</td>
        <td class="num">${fmtPct(s.directionHitRate, 1, false)}</td>
        <td class="num">${fmtPct(s.impliedMaePct, 2, false)}</td>
        <td class="num">${fmtPct(s.zeroBaselineMaePct, 2, false)}</td>
        <td class="num ${edgeClass}">${fmtPct(s.maeEdgePct, 2, true)}</td>
      </tr>`;
    })
    .join("");

  const bodyHtml = `
    <h1>Do Solana Tokenized Stocks Price Weekend Gaps?</h1>
    <p class="lead">
      Empirical tracker comparing 24/7 Solana tokenized stock prices (<strong>last 4h completed VWAP before 09:30 ET</strong>, adjusted for Friday close basis) against Monday Wall Street open gaps and a strict <strong>0% gap baseline</strong>.
    </p>
    ${windowStatusBanner}
    ${emptyStateNotice}
    <section aria-label="Aggregate summary" class="grid-cards">
      <div class="card">
        <div class="metric-label">Primary Direction Hit Rate</div>
        <div class="metric-val">${fmtPct(aggHitRate, 1, false)}</div>
        <div class="metric-sub">${aggHits} hits across ${totalSamples} weekend pairs</div>
      </div>
      <div class="card">
        <div class="metric-label">Weekend Tape MAE</div>
        <div class="metric-val">${fmtPct(aggModelMae, 2, false)}</div>
        <div class="metric-sub">Mean absolute gap prediction error</div>
      </div>
      <div class="card">
        <div class="metric-label">Zero-Gap Baseline MAE</div>
        <div class="metric-val">${fmtPct(aggZeroMae, 2, false)}</div>
        <div class="metric-sub">Error if predicting 0% Monday gap every week</div>
      </div>
      <div class="card">
        <div class="metric-label">Model Edge vs 0% Baseline</div>
        <div class="metric-val ${aggZeroMae !== null && aggModelMae !== null && aggZeroMae > aggModelMae ? "pos" : ""}">${aggZeroMae !== null && aggModelMae !== null ? fmtPct(aggZeroMae - aggModelMae, 2, true) : "N/A"}</div>
        <div class="metric-sub">${qualifiedPrimary.length} active primary xStocks pools tracked</div>
      </div>
    </section>

    <h2>Accuracy Leaderboard &amp; Zero-Gap Baseline Benchmark</h2>
    <p class="metric-sub" style="margin-bottom:10px;">
      Edge = Zero-Gap Baseline MAE minus Model MAE (positive means Solana weekend trading improves on naively predicting 0% change). Tokens with fewer than 4 completed weekends are flagged and sorted below the qualified tier.
    </p>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Token</th>
            <th>Issuer</th>
            <th class="num">Liquidity</th>
            <th>Sample</th>
            <th class="num">Dir Hit %</th>
            <th class="num">Model MAE</th>
            <th class="num">0%-Gap MAE</th>
            <th class="num">Edge vs 0%</th>
            <th class="num">Pearson r</th>
          </tr>
        </thead>
        <tbody>
          ${leaderboardRows}
        </tbody>
      </table>
    </div>

    <h2>Implied vs. Actual Monday Open Gaps (xStocks Primary Track)</h2>
    <div class="chart-box">
      ${renderScatterSvg(input.observations)}
      <div class="chart-caption">
        <span>Green = correct gap direction · Red = wrong direction · Dashed diagonal = perfect implied pricing</span>
        <span>Zero lookahead: hourly candles completed strictly before 09:30 ET · Data by CoinGecko API</span>
      </div>
    </div>

    <h2>Cross-Issuer Liquidity Comparison (xStocks vs. Ondo on Solana)</h2>
    <p class="metric-sub" style="margin-bottom:10px;">
      Comparing Raydium CLMM pools (xStocks) against Manifest CLOB pools (Ondo) on identical underlying equities demonstrates why AMM depth governs weekend gap signal quality.
    </p>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Token</th>
            <th>Stock</th>
            <th>Issuer / Venue</th>
            <th class="num">Liquidity</th>
            <th class="num">Weekends</th>
            <th class="num">Dir Hit %</th>
            <th class="num">Model MAE</th>
            <th class="num">0%-Gap MAE</th>
            <th class="num">Edge vs 0%</th>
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
  });
}

export function renderLiveTapePage(live: LiveTapeSnapshot): string {
  const modePill =
    live.mode === "weekend_live"
      ? `<span class="pill pill-good">WEEKEND TAPE LIVE</span>`
      : `<span class="pill pill-muted">US EQUITY SESSION OPEN / WAIT</span>`;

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

  const bodyHtml = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">
      <div>
        <h1>Live Weekend Tape</h1>
        <p class="lead">
          ${modePill} · Window <span class="mono">${escHtml(live.window.closeDateEt)}</span> Close -> <span class="mono">${escHtml(live.window.openDateEt)}</span> Open (${live.window.durationHours}h). Snapshot UTC: <span class="mono">${escHtml(live.nowUtcIso.slice(0, 19))}Z</span>.
        </p>
      </div>
      <div>
        <span id="live-sync-status" class="metric-sub" style="margin-right:8px;"></span>
        <button id="live-sync-btn" type="button" class="btn" onclick="triggerSync('live-sync-btn', 'live-sync-status', false)">Refresh Live Quotes</button>
      </div>
    </div>

    <div class="banner">
      <div>
        Implied gap adjusts current Solana pool prices for Friday's equity-to-token basis. Tokens under \$200K pool depth or \$10K weekend turnover carry an explicit <strong>Low Liquidity Warning</strong>.
      </div>
      <span class="metric-sub">Data by CoinGecko API</span>
    </div>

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
            <th class="num">Wkd Volume</th>
            <th class="num">Pool Liq</th>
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
