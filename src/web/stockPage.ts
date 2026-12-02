import type { TokenAccuracySummary, WeekendGapObservation } from "../metrics/engine.js";
import type { StockTokenSpec } from "../universe/tokens.js";
import { escHtml, fmtNum, fmtPct, fmtUsd, renderPageShell } from "./layout.js";

function renderStockGapChartSvg(symbol: string, observations: WeekendGapObservation[]): string {
  const rows = [...observations].filter((o) => o.dataStatus === "complete").reverse();
  if (rows.length === 0) {
    return `<div style="padding:24px;text-align:center;color:#5b616e;">No completed weekend bars recorded yet for ${escHtml(symbol)}.</div>`;
  }

  const w = Math.max(680, rows.length * 42 + 90);
  const h = 300;
  const padL = 54;
  const padR = 20;
  const padT = 24;
  const gapPlotH = 170;
  const volTop = 216;
  const volH = 44;

  const maxGap = Math.max(
    0.02,
    ...rows.map((r) => Math.max(Math.abs(r.impliedGapPct), Math.abs(r.actualGapPct)))
  );
  const maxVol = Math.max(1, ...rows.map((r) => r.weekendVolumeUsd));
  const zeroY = padT + gapPlotH / 2;
  const scaleY = (val: number) => zeroY - (val / maxGap) * (gapPlotH / 2 - 12);

  const slotW = (w - padL - padR) / rows.length;
  const barW = Math.max(6, Math.min(14, slotW * 0.34));

  const items = rows
    .map((r, i) => {
      const xCenter = padL + slotW * (i + 0.5);
      const impY = scaleY(r.impliedGapPct);
      const actY = scaleY(r.actualGapPct);

      const impBarY = Math.min(zeroY, impY);
      const impBarH = Math.max(1.5, Math.abs(impY - zeroY));
      const actBarY = Math.min(zeroY, actY);
      const actBarH = Math.max(1.5, Math.abs(actY - zeroY));

      const volBarH = (r.weekendVolumeUsd / maxVol) * volH;
      const volBarY = volTop + volH - volBarH;

      const label = r.openDateEt.slice(5);
      const tip = `${r.windowId}: Implied ${fmtPct(r.impliedGapPct)} vs Actual ${fmtPct(r.actualGapPct)} · Wkd Vol ${fmtUsd(r.weekendVolumeUsd, true)}`;

      return `<g>
        <title>${escHtml(tip)}</title>
        <rect x="${(xCenter - barW - 1).toFixed(1)}" y="${impBarY.toFixed(1)}" width="${barW.toFixed(1)}" height="${impBarH.toFixed(1)}" fill="#0f5c4d" rx="1.5" />
        <rect x="${(xCenter + 1).toFixed(1)}" y="${actBarY.toFixed(1)}" width="${barW.toFixed(1)}" height="${actBarH.toFixed(1)}" fill="#d97706" rx="1.5" />
        <rect x="${(xCenter - barW).toFixed(1)}" y="${volBarY.toFixed(1)}" width="${(barW * 2).toFixed(1)}" height="${Math.max(1, volBarH).toFixed(1)}" fill="#8fa39d" fill-opacity="0.65" />
        ${i % Math.max(1, Math.ceil(rows.length / 10)) === 0 ? `<text x="${xCenter.toFixed(1)}" y="${h - 10}" text-anchor="middle" font-size="10" fill="#5b616e">${escHtml(label)}</text>` : ""}
      </g>`;
    })
    .join("");

  return `<div style="overflow-x:auto;">
    <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${escHtml(symbol)} implied vs actual weekend gap history" style="width:100%;min-width:620px;height:auto;display:block;">
      <rect x="${padL}" y="${padT}" width="${w - padL - padR}" height="${gapPlotH}" fill="#fbfaf7" stroke="#dad5c9" />
      <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${w - padR}" y2="${zeroY.toFixed(1)}" stroke="#8d877a" />
      <rect x="${padL + 8}" y="${padT + 8}" width="10" height="10" fill="#0f5c4d" />
      <text x="${padL + 22}" y="${padT + 17}" font-size="11" fill="#16181d">Solana Implied Gap (4h VWAP)</text>
      <rect x="${padL + 195}" y="${padT + 8}" width="10" height="10" fill="#d97706" />
      <text x="${padL + 209}" y="${padT + 17}" font-size="11" fill="#16181d">Wall St Actual Monday Gap</text>
      <text x="6" y="${padT + 12}" font-size="10" fill="#5b616e">+${(maxGap * 100).toFixed(1)}%</text>
      <text x="16" y="${zeroY + 4}" font-size="10" fill="#5b616e">0%</text>
      <text x="6" y="${padT + gapPlotH - 4}" font-size="10" fill="#5b616e">-${(maxGap * 100).toFixed(1)}%</text>
      <text x="6" y="${volTop + 12}" font-size="10" fill="#5b616e">Vol</text>
      ${items}
      <text x="${w - padR}" y="${volTop + volH}" text-anchor="end" font-size="10" fill="#5b616e">Data by CoinGecko API</text>
    </svg>
  </div>`;
}

export function renderStockDetailPage(input: {
  spec: StockTokenSpec;
  summary: TokenAccuracySummary;
  observations: WeekendGapObservation[];
  sibling?: { spec: StockTokenSpec; summary: TokenAccuracySummary } | null;
}): string {
  const { spec, summary, observations, sibling } = input;
  const edgeClass =
    summary.maeEdgePct == null ? "" : summary.maeEdgePct > 0 ? "pos" : "neg";

  const siblingBanner = sibling
    ? `<div class="banner">
        <div>
          <strong>Cross-Issuer Comparison:</strong> Compare <span class="mono">${escHtml(spec.symbol)}</span> (${escHtml(spec.issuer)}) against <a href="/stocks/${encodeURIComponent(sibling.spec.symbol)}" class="mono" style="font-weight:700;">${escHtml(sibling.spec.symbol)}</a> (${escHtml(sibling.spec.issuer)}, ${escHtml(sibling.spec.dexId)}, ${fmtUsd(sibling.summary.latestLiquidityUsd, true)} liq, n=${sibling.summary.sampleCount}).
        </div>
        <a href="/stocks/${encodeURIComponent(sibling.spec.symbol)}" class="nav-link">Inspect ${escHtml(sibling.spec.symbol)} -&gt;</a>
      </div>`
    : "";

  const sampleNotice = !summary.hasMinimumSample
    ? `<div class="banner banner-warn">
        <div>
          <strong>Insufficient Sample Notice:</strong> Only ${summary.sampleCount} completed weekend(s) recorded (minimum threshold is 4 weekends before interpreting accuracy statistics).
        </div>
      </div>`
    : "";

  const rowsHtml = observations
    .map((o) => {
      if (o.dataStatus !== "complete") {
        return `<tr>
          <td class="mono">${escHtml(o.closeDateEt)} -&gt; ${escHtml(o.openDateEt)}</td>
          <td class="num">${fmtUsd(o.stockClosePrice)}</td>
          <td class="num">${fmtUsd(o.stockOpenPrice)}</td>
          <td class="num">${fmtPct(o.actualGapPct)}</td>
          <td colspan="6"><span class="pill pill-muted">Missing token OHLCV</span></td>
        </tr>`;
      }
      const badge = o.directionHit
        ? `<span class="pill pill-good">HIT</span>`
        : `<span class="pill pill-bad">MISS</span>`;
      const specialFlags = [
        o.isEarlyClose ? `<span class="pill pill-muted">13:00 ET Close</span>` : "",
        o.isExtendedHoliday ? `<span class="pill pill-muted">Holiday</span>` : "",
        o.lowLiquidityWarning ? `<span class="pill pill-warn">Thin Vol/Liq</span>` : "",
      ]
        .filter(Boolean)
        .join(" ");

      return `<tr>
        <td>
          <div class="mono">${escHtml(o.closeDateEt)} -&gt; ${escHtml(o.openDateEt)}</div>
          <div class="metric-sub">${o.durationHours}h ${specialFlags}</div>
        </td>
        <td class="num">${fmtUsd(o.stockClosePrice)}</td>
        <td class="num">${fmtUsd(o.stockOpenPrice)}</td>
        <td class="num">${fmtUsd(o.tokenFriClosePrice)} <span class="metric-sub">(${fmtPct(o.fridayPremiumPct, 2, true)})</span></td>
        <td class="num">${fmtUsd(o.preOpenVwap)} <span class="metric-sub">(${o.preOpenVwapHours}h)</span></td>
        <td class="num ${o.impliedGapPct >= 0 ? "pos" : "neg"}">${fmtPct(o.impliedGapPct)}</td>
        <td class="num ${o.actualGapPct >= 0 ? "pos" : "neg"}">${fmtPct(o.actualGapPct)}</td>
        <td class="num">${fmtPct(o.absErrorPct, 2, false)} <span class="metric-sub">vs ${fmtPct(o.zeroBaselineAbsErrorPct, 2, false)}</span></td>
        <td class="num">${fmtUsd(o.weekendVolumeUsd, true)}</td>
        <td>${badge}</td>
      </tr>`;
    })
    .join("");

  const bodyHtml = `
    <div style="margin-bottom:10px;"><a href="/">&lt;- Back to Leaderboard</a></div>
    <h1>${escHtml(spec.symbol)} — ${escHtml(spec.companyName)} (${escHtml(spec.underlying)})</h1>
    <p class="lead">
      Issuer: <strong>${escHtml(spec.issuer)}</strong> · Venue: <span class="mono">${escHtml(spec.dexId)}</span> · Mint: <span class="mono">${escHtml(spec.mint)}</span> · Pool: <span class="mono">${escHtml(spec.poolAddress)}</span>
    </p>
    ${sampleNotice}
    ${siblingBanner}

    <section aria-label="Token metrics" class="grid-cards">
      <div class="card">
        <div class="metric-label">Direction Hit Rate</div>
        <div class="metric-val">${fmtPct(summary.directionHitRate, 1, false)}</div>
        <div class="metric-sub">${summary.sampleCount} completed weekends</div>
      </div>
      <div class="card">
        <div class="metric-label">Model MAE vs 0% Baseline</div>
        <div class="metric-val">${fmtPct(summary.impliedMaePct, 2, false)}</div>
        <div class="metric-sub">Baseline: ${fmtPct(summary.zeroBaselineMaePct, 2, false)} · Edge: <span class="${edgeClass}">${fmtPct(summary.maeEdgePct, 2, true)}</span></div>
      </div>
      <div class="card">
        <div class="metric-label">Pearson Correlation (r)</div>
        <div class="metric-val">${fmtNum(summary.pearsonR, 2)}</div>
        <div class="metric-sub">Avg Fri Basis: ${fmtPct(summary.avgFridayPremiumPct, 2, true)}</div>
      </div>
      <div class="card">
        <div class="metric-label">Pool Liquidity &amp; Wkd Vol</div>
        <div class="metric-val">${fmtUsd(summary.latestLiquidityUsd, true)}</div>
        <div class="metric-sub">Avg weekend vol: ${fmtUsd(summary.avgWeekendVolumeUsd, true)}</div>
      </div>
    </section>

    <h2>Weekend-by-Weekend Gap Accuracy &amp; Activity</h2>
    <div class="chart-box">
      ${renderStockGapChartSvg(spec.symbol, observations)}
      <div class="chart-caption">
        <span>Each cluster compares 4h pre-open Solana VWAP implied gap against actual Wall Street Monday opening gap</span>
        <span>Zero lookahead · Data by CoinGecko API</span>
      </div>
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Weekend Window (ET)</th>
            <th class="num">US Fri Close</th>
            <th class="num">US Mon Open</th>
            <th class="num">Token Fri (Basis)</th>
            <th class="num">Pre-Open VWAP</th>
            <th class="num">Implied Gap</th>
            <th class="num">Actual Gap</th>
            <th class="num">Abs Err vs 0%</th>
            <th class="num">Wkd Vol</th>
            <th>Direction</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || '<tr><td colspan="10">No weekend records found yet.</td></tr>'}
        </tbody>
      </table>
    </div>
  `;

  return renderPageShell({
    title: spec.symbol,
    activeNav: "home",
    bodyHtml,
  });
}
