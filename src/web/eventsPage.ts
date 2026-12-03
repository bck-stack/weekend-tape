import type { AnalyzedNewsEvent } from "../metrics/events.js";
import { escHtml, fmtPct, fmtUsd, renderPageShell } from "./layout.js";

function renderEventChartSvg(ev: AnalyzedNewsEvent): string {
  const w = 680;
  const h = 210;
  const padL = 56;
  const padR = 24;
  const padT = 22;
  const padB = 34;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const maxMin = Math.max(240, ev.trajectory[ev.trajectory.length - 1]?.minutesAfter ?? 240);
  const allPcts = [ev.targetEquityGapPct, 0, ...ev.trajectory.map((p) => p.movePct)];
  const minY = Math.min(...allPcts);
  const maxY = Math.max(...allPcts);
  const spanY = Math.max(0.005, maxY - minY);
  const yLow = minY - spanY * 0.15;
  const yHigh = maxY + spanY * 0.15;

  const toX = (m: number) => padL + (m / maxMin) * innerW;
  const toY = (v: number) => padT + ((yHigh - v) / (yHigh - yLow)) * innerH;

  const zeroY = toY(0);
  const targetY = toY(ev.targetEquityGapPct);
  const linePoints = ev.trajectory
    .map((p) => `${toX(p.minutesAfter).toFixed(1)},${toY(p.movePct).toFixed(1)}`)
    .join(" ");

  const m80Marker =
    ev.minutesTo80Pct != null
      ? `<line x1="${toX(ev.minutesTo80Pct).toFixed(1)}" y1="${padT}" x2="${toX(ev.minutesTo80Pct).toFixed(1)}" y2="${padT + innerH}" stroke="#126b3d" stroke-dasharray="4 3" />
         <text x="${Math.min(w - padR - 4, toX(ev.minutesTo80Pct) + 5).toFixed(1)}" y="${padT + 14}" font-size="11" font-weight="700" fill="#126b3d">80% in ${ev.minutesTo80Pct}m</text>`
      : "";

  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="Solana 5-minute reaction for ${escHtml(ev.title)}" style="width:100%;max-width:680px;height:auto;display:block;">
    <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${w - padR}" y2="${zeroY.toFixed(1)}" stroke="#dad5c9" />
    <line x1="${padL}" y1="${targetY.toFixed(1)}" x2="${w - padR}" y2="${targetY.toFixed(1)}" stroke="#d97706" stroke-dasharray="5 4" stroke-width="1.5" />
    <text x="${padL + 6}" y="${Math.max(padT + 12, targetY - 5).toFixed(1)}" font-size="11" font-weight="650" fill="#b45309">Wall St Open Target (${escHtml(fmtPct(ev.targetEquityGapPct))})</text>
    ${m80Marker}
    <polyline fill="none" stroke="#0f5c4d" stroke-width="2.4" points="${linePoints}" />
    <text x="${padL}" y="${h - 10}" font-size="11" fill="#525866">Release (0m)</text>
    <text x="${toX(60).toFixed(1)}" y="${h - 10}" text-anchor="middle" font-size="11" fill="#525866">+60m</text>
    <text x="${toX(120).toFixed(1)}" y="${h - 10}" text-anchor="middle" font-size="11" fill="#525866">+120m</text>
    <text x="${toX(240).toFixed(1)}" y="${h - 10}" text-anchor="end" font-size="11" fill="#525866">+240m (4h)</text>
    <text x="${padL - 6}" y="${zeroY + 4}" text-anchor="end" font-size="10" fill="#525866">0%</text>
  </svg>`;
}

export function renderEventsStudyPage(events: AnalyzedNewsEvent[]): string {
  const leaderboardRows = events
    .map((e) => {
      const m50 = e.minutesTo50Pct != null ? `${e.minutesTo50Pct} min` : ">240 min";
      const m80 = e.minutesTo80Pct != null ? `${e.minutesTo80Pct} min` : ">240 min";
      return `<tr>
        <td><strong>${escHtml(e.title)}</strong><div class="metric-sub">${escHtml(e.releaseLabelEt)} · <a href="${escHtml(e.sourceUrl)}" target="_blank" rel="noopener">${escHtml(e.sourceLabel)}</a></div></td>
        <td><a href="/stocks/${encodeURIComponent(e.symbol)}" class="mono" style="font-weight:700;">${escHtml(e.symbol)}</a> <span class="pill pill-muted">${escHtml(e.category)}</span></td>
        <td class="num ${e.targetEquityGapPct >= 0 ? "pos" : "neg"}">${fmtPct(e.targetEquityGapPct)}</td>
        <td class="num ${e.solana4hMovePct >= 0 ? "pos" : "neg"}">${fmtPct(e.solana4hMovePct)}</td>
        <td class="num"><strong>${escHtml(m50)}</strong></td>
        <td class="num"><strong>${escHtml(m80)}</strong></td>
      </tr>`;
    })
    .join("");

  const chartsHtml = events
    .map(
      (e) => `<div class="chart-box">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:8px;">
          <div>
            <strong>${escHtml(e.title)}</strong> · <span class="mono">${escHtml(e.symbol)}</span> (${escHtml(e.releaseLabelEt)})
          </div>
          <span class="pill ${e.minutesTo80Pct != null ? "pill-good" : "pill-warn"}">
            ${e.minutesTo80Pct != null ? `80% repriced in ${e.minutesTo80Pct} min` : "Gradual (>4h)"}
          </span>
        </div>
        ${renderEventChartSvg(e)}
        <div class="chart-caption">
          <span>Pre-release ${escHtml(e.symbol)}: ${fmtUsd(e.preEventPrice)} -&gt; +4h: ${fmtUsd(e.post4hPrice)} | ${escHtml(e.underlying)}: ${fmtUsd(e.equityPrevClose)} -&gt; ${fmtUsd(e.equityNextOpen)}</span>
          <span>Data by CoinGecko API (5m bars)</span>
        </div>
      </div>`
    )
    .join("");

  const bodyHtml = `
    <div>
      <h1>How Fast Does Solana Price Wall Street News?</h1>
      <p class="lead">Using real 5-minute CoinGecko OHLCV bars around major 2026 after-hours earnings and pre-market Jobs and CPI releases, we measure how many minutes elapsed before Solana pools priced 50% and 80% of the next regular-session US equity gap.</p>
    </div>

    <h2>Reaction Speed Leaderboard (Fastest to Slowest)</h2>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Scheduled Release</th>
            <th>Solana Pool</th>
            <th class="num">Wall St Gap</th>
            <th class="num">Solana 4h Move</th>
            <th class="num">Time to 50%</th>
            <th class="num">Time to 80%</th>
          </tr>
        </thead>
        <tbody>${leaderboardRows}</tbody>
      </table>
    </div>
    <p class="metric-sub" style="margin:-10px 0 22px;">
      <strong>Method notes:</strong> Intraday announcements during regular NYSE trading hours (such as FOMC decisions at 14:00 ET) are excluded because cash equities are open at release time, so "next regular-session gap" does not apply. Where Time to 50% and Time to 80% match (Nov 6 BLS Jobs: 80m / 80m), a single 5-minute candle crossed both thresholds relative to a small +0.25% equity gap. Sample size here is small (${events.length} out-of-session catalysts).
    </p>

    <h2>5-Minute Reaction Charts</h2>
    ${chartsHtml}
  `;

  return renderPageShell({
    title: "News Reaction Study",
    activeNav: "events",
    bodyHtml,
  });
}
