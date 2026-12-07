import { isBasisPlausible, isPoolReserveTrustworthy } from "../metrics/engine.js";
import type { OvernightStudyResult } from "../metrics/overnight.js";
import { escHtml, fmtPct, fmtPp, fmtUsd, renderPageShell } from "./layout.js";

function renderOvernightLadderSvg(study: OvernightStudyResult): string {
  const w = 720;
  const h = 250;
  const padL = 52;
  const padR = 24;
  const padT = 24;
  const chartH = 128;
  const slotW = (w - padL - padR) / Math.max(1, study.checkpoints.length);
  const barW = 84;
  const y50 = padT + chartH * 0.5;

  const bars = study.checkpoints
    .map((cp, i) => {
      const cx = padL + slotW * (i + 0.5);
      const pct = cp.hitRate ?? 0;
      const barH = Math.max(2, pct * chartH);
      const barY = padT + chartH - barH;
      const fill = cp.checkpoint === "mon_pre_market" ? "#126b3d" : cp.checkpoint === "fri_after_hours" ? "#0f5c4d" : "#4e7a71";
      const pctText = cp.hitRate != null ? `${(cp.hitRate * 100).toFixed(1)}%` : "N/A";
      const missText =
        cp.avgMissPct != null && cp.noChangeGuessMissPct != null
          ? `Miss ${(cp.avgMissPct * 100).toFixed(2)}% vs ${(cp.noChangeGuessMissPct * 100).toFixed(2)}%`
          : "No data";
      const countText = `${cp.hits}/${cp.pairCount}`;
      return `<g>
        <rect x="${(cx - barW / 2).toFixed(1)}" y="${barY.toFixed(1)}" width="${barW}" height="${barH.toFixed(1)}" fill="${fill}" rx="5" />
        <text x="${cx.toFixed(1)}" y="${Math.max(padT + 14, barY - 7).toFixed(1)}" text-anchor="middle" font-size="14" font-weight="750" fill="#16181d">${escHtml(pctText)}</text>
        <text x="${cx.toFixed(1)}" y="${(padT + chartH + 18).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="#16181d">${escHtml(cp.shortLabel.split(" (")[0])}</text>
        <text x="${cx.toFixed(1)}" y="${(padT + chartH + 34).toFixed(1)}" text-anchor="middle" font-size="11" fill="#525866">${escHtml(cp.caption)}</text>
        <text x="${cx.toFixed(1)}" y="${(padT + chartH + 52).toFixed(1)}" text-anchor="middle" font-size="10.5" fill="#126b3d" font-weight="650">${escHtml(missText)}</text>
        <text x="${cx.toFixed(1)}" y="${(padT + chartH + 68).toFixed(1)}" text-anchor="middle" font-size="10" fill="#525866">${escHtml(countText)}</text>
      </g>`;
    })
    .join("");

  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Weekday overnight checkpoint accuracy ladder" style="width:100%;max-width:720px;height:auto;display:block;margin:0 auto;">
    <line x1="${padL}" y1="${y50}" x2="${w - padR}" y2="${y50}" stroke="#9ca3af" stroke-dasharray="4 4" />
    <text x="${padL - 8}" y="${y50 + 4}" text-anchor="end" font-size="10" fill="#525866">50%</text>
    <line x1="${padL}" y1="${padT + chartH}" x2="${w - padR}" y2="${padT + chartH}" stroke="#16181d" stroke-width="1.2" />
    ${bars}
  </svg>`;
}

export function renderOvernightPage(study: OvernightStudyResult, weekends: number | null = null): string {
  const preMarket = study.checkpoints.find((c) => c.checkpoint === "mon_pre_market");
  const leadSentence =
    preMarket && preMarket.hitRate != null && preMarket.avgMissPct != null && preMarket.noChangeGuessMissPct != null
      ? `Across ${study.totalNights} weekday nights (${study.totalPairs} primary stock nights), Solana's 04:00 ET overnight price pointed the right way ${(preMarket.hitRate * 100).toFixed(1)}% of the time, with ${(preMarket.avgMissPct * 100).toFixed(2)}% average miss vs ${(preMarket.noChangeGuessMissPct * 100).toFixed(2)}% for guessing zero gap.`
      : "Waiting for stored OHLCV and equity bars to compute weekday overnight gaps.";

  const rowsHtml = study.tokenSummaries
    .map((s) => {
      const cls =
        s.maeEdgePct == null ? "" : s.maeEdgePct > 0 ? "pos" : "neg";
      const unreliable =
        !isPoolReserveTrustworthy(s.latestLiquidityUsd) ||
        (s.avgFridayPremiumPct != null && !isBasisPlausible(s.avgFridayPremiumPct));
      return `<tr>
        <td><a href="/stocks/${encodeURIComponent(s.symbol)}" class="mono" style="font-weight:700;">${escHtml(s.symbol)}</a> <span class="metric-sub">${escHtml(s.issuer)}</span></td>
        <td class="num">${s.sampleCount}</td>
        ${
          unreliable
            ? `<td colspan="4" class="metric-sub" style="text-align:center;">No reliable pool price</td>`
            : `<td class="num">${s.directionHitRate != null ? fmtPct(s.directionHitRate, 1, false) : "N/A"}</td>
        <td class="num">${s.impliedMaePct != null ? fmtPct(s.impliedMaePct, 2, false) : "N/A"}</td>
        <td class="num">${s.zeroBaselineMaePct != null ? fmtPct(s.zeroBaselineMaePct, 2, false) : "N/A"}</td>
        <td class="num ${cls}">${s.maeEdgePct != null ? fmtPp(s.maeEdgePct, 2, true) : "N/A"}</td>`
        }
        <td class="num">${fmtUsd(s.avgWeekendVolumeUsd, true)}</td>
      </tr>`;
    })
    .join("");

  const recentRows = study.sampleObservations
    .filter((o) => o.dataStatus === "complete" && isBasisPlausible(o.fridayPremiumPct))
    .slice(0, 12)
    .map(
      (o) => `<tr>
        <td class="mono">${escHtml(o.closeDateEt)} -&gt; ${escHtml(o.openDateEt)}</td>
        <td class="mono">${escHtml(o.symbol)}</td>
        <td class="num ${o.impliedGapPct >= 0 ? "pos" : "neg"}">${fmtPct(o.impliedGapPct)}</td>
        <td class="num ${o.actualGapPct >= 0 ? "pos" : "neg"}">${fmtPct(o.actualGapPct)}</td>
        <td class="num">${fmtPct(o.absErrorPct, 2, false)}</td>
        <td>${o.directionHit ? '<span class="pill pill-good">RIGHT</span>' : '<span class="pill pill-bad">MISS</span>'}</td>
      </tr>`
    )
    .join("");

  const bodyHtml = `
    <div>
      <h1>Every Night, Not Only Weekends</h1>
      <p class="lead">${escHtml(leadSentence)}</p>
    </div>

    <div class="banner">
      <div><strong>~4x more observations than weekends:</strong> Weekday after-hours sessions close at 20:00 ET, giving nearly 4x as many independent nights (${study.totalNights} weekday nights${weekends ? ` vs ${weekends} weekends` : ""}) to verify Solana overnight price discovery before US pre-market opens at 04:00 ET.</div>
    </div>

    <div class="chart-box">
      ${renderOvernightLadderSvg(study)}
      <div class="chart-caption">
        <span>Same zero-lookahead 4h VWAP basis-adjusted method applied to weekday overnight sessions</span>
        <span>Data by CoinGecko API</span>
      </div>
    </div>

    <h2>Overnight Accuracy by Token (04:00 ET Pre-Market Cutoff)</h2>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Token</th>
            <th class="num">Nights</th>
            <th class="num">Direction Right</th>
            <th class="num">Solana Avg Miss</th>
            <th class="num">"No Change" Miss</th>
            <th class="num">Better Than "No Change" By (pp)</th>
            <th class="num">Avg Overnight Vol</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>

    ${
      recentRows
        ? `<h2>Latest Weekday Nights</h2>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Overnight Session (ET)</th>
                  <th>Token</th>
                  <th class="num">Solana 04:00 ET Read</th>
                  <th class="num">Next Open Gap</th>
                  <th class="num">Miss</th>
                  <th>Direction</th>
                </tr>
              </thead>
              <tbody>${recentRows}</tbody>
            </table>
          </div>`
        : ""
    }
  `;

  return renderPageShell({
    title: "Overnight Study",
    activeNav: "overnight",
    bodyHtml,
  });
}
