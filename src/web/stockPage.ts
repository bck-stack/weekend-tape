import {
  CHECKPOINT_IDS,
  isBasisPlausible,
  isPoolReserveTrustworthy,
  summarizeTokenAccuracy,
  type CheckpointId,
  type TokenAccuracySummary,
  type WeekendGapObservation,
} from "../metrics/engine.js";
import { estimatePoolTradeImpact } from "../metrics/liquidity.js";
import type { StockTokenSpec } from "../universe/tokens.js";
import { escHtml, fmtNum, fmtPct, fmtPp, fmtUsd, renderPageShell } from "./layout.js";

const CP_SHORT: Record<CheckpointId, string> = {
  fri_after_hours: "Fri 20:00 ET (after-hours)",
  sun_pre_futures: "Sun 18:00 ET (pre-futures)",
  mon_pre_market: "Mon 04:00 ET (pre-market)",
  mon_pre_open: "Mon 09:30 ET (open)",
};

function renderStockGapChartSvg(symbol: string, observations: WeekendGapObservation[]): string {
  // Chart compares the pre-market 04:00 ET implied gap against actual Monday open gap
  const preMarketRows = [...observations]
    .filter((o) => o.checkpoint === "mon_pre_market" && o.dataStatus === "complete")
    .reverse();
  const rows =
    preMarketRows.length > 0
      ? preMarketRows
      : [...observations].filter((o) => o.checkpoint === "mon_pre_open" && o.dataStatus === "complete").reverse();

  if (rows.length === 0) {
    return `<div style="padding:24px;text-align:center;color:#525866;">No completed weekend bars recorded yet for ${escHtml(symbol)}.</div>`;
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
      const tip = `${r.windowId}: Solana 04:00 ET read ${fmtPct(r.impliedGapPct)} vs Opened ${fmtPct(r.actualGapPct)} · Wkd Vol ${fmtUsd(r.weekendVolumeUsd, true)}`;

      return `<g>
        <title>${escHtml(tip)}</title>
        <rect x="${(xCenter - barW - 1).toFixed(1)}" y="${impBarY.toFixed(1)}" width="${barW.toFixed(1)}" height="${impBarH.toFixed(1)}" fill="#0f5c4d" rx="1.5" />
        <rect x="${(xCenter + 1).toFixed(1)}" y="${actBarY.toFixed(1)}" width="${barW.toFixed(1)}" height="${actBarH.toFixed(1)}" fill="#d97706" rx="1.5" />
        <rect x="${(xCenter - barW).toFixed(1)}" y="${volBarY.toFixed(1)}" width="${(barW * 2).toFixed(1)}" height="${Math.max(1, volBarH).toFixed(1)}" fill="#8fa39d" fill-opacity="0.65" />
        ${i % Math.max(1, Math.ceil(rows.length / 10)) === 0 ? `<text x="${xCenter.toFixed(1)}" y="${h - 10}" text-anchor="middle" font-size="10" fill="#525866">${escHtml(label)}</text>` : ""}
      </g>`;
    })
    .join("");

  return `<div style="overflow-x:auto;">
    <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${escHtml(symbol)} weekend implied vs actual gap history" style="width:100%;min-width:620px;height:auto;display:block;">
      <rect x="${padL}" y="${padT}" width="${w - padL - padR}" height="${gapPlotH}" fill="#fbfaf7" stroke="#dad5c9" />
      <line x1="${padL}" y1="${zeroY.toFixed(1)}" x2="${w - padR}" y2="${zeroY.toFixed(1)}" stroke="#8d877a" />
      <rect x="${padL + 8}" y="${padT + 8}" width="10" height="10" fill="#0f5c4d" />
      <text x="${padL + 22}" y="${padT + 17}" font-size="11" fill="#16181d">Solana Implied Gap (Mon 04:00 ET)</text>
      <rect x="${padL + 215}" y="${padT + 8}" width="10" height="10" fill="#d97706" />
      <text x="${padL + 229}" y="${padT + 17}" font-size="11" fill="#16181d">Wall St Actual Monday Open Gap</text>
      <text x="6" y="${padT + 12}" font-size="10" fill="#525866">+${(maxGap * 100).toFixed(1)}%</text>
      <text x="16" y="${zeroY + 4}" font-size="10" fill="#525866">0%</text>
      <text x="6" y="${padT + gapPlotH - 4}" font-size="10" fill="#525866">-${(maxGap * 100).toFixed(1)}%</text>
      <text x="6" y="${volTop + 12}" font-size="10" fill="#525866">Vol</text>
      ${items}
      <text x="${w - padR}" y="${volTop + volH}" text-anchor="end" font-size="10" fill="#525866">Data by CoinGecko API</text>
    </svg>
  </div>`;
}

export function renderStockDetailPage(input: {
  spec: StockTokenSpec;
  summary: TokenAccuracySummary;
  observations: WeekendGapObservation[];
  sibling?: { spec: StockTokenSpec; summary: TokenAccuracySummary } | null;
  origin?: string;
}): string {
  const { spec, summary, observations, sibling } = input;
  const edgeClass =
    summary.maeEdgePct == null ? "" : summary.maeEdgePct > 0 ? "pos" : "neg";

  // Group all observations by windowId so each weekend row shows all 4 checkpoints
  const byWindow = new Map<string, Map<CheckpointId, WeekendGapObservation>>();
  for (const o of observations) {
    let inner = byWindow.get(o.windowId);
    if (!inner) {
      inner = new Map();
      byWindow.set(o.windowId, inner);
    }
    inner.set(o.checkpoint, o);
  }
  const sortedWindowIds = [...byWindow.keys()].sort((a, b) => b.localeCompare(a));

  const latestMonObs =
    observations.find((o) => o.checkpoint === "mon_pre_open" && o.dataStatus === "complete") ??
    observations.find((o) => o.dataStatus === "complete");
  const liqProfile = estimatePoolTradeImpact(
    spec.symbol,
    spec.poolAddress,
    spec.dexId,
    summary.latestLiquidityUsd,
    latestMonObs?.weekendVolumeUsd ?? null
  );

  const cpBreakdownRows = CHECKPOINT_IDS.map((cp) => {
    const cpObs = observations.filter(
      (o) => o.checkpoint === cp && o.dataStatus === "complete" && o.preOpenVolumeUsd > 0
    );
    const cpSummary = summarizeTokenAccuracy(cpObs, {
      symbol: spec.symbol,
      underlying: spec.underlying,
      issuer: spec.issuer,
      latestLiquidityUsd: summary.latestLiquidityUsd,
    });
    const savClass = cpSummary.maeEdgePct == null ? "" : cpSummary.maeEdgePct > 0 ? "pos" : "neg";
    return `<tr>
      <td><strong>${escHtml(CP_SHORT[cp])}</strong></td>
      <td class="num">${cpSummary.sampleCount}</td>
      <td class="num">${fmtPct(cpSummary.directionHitRate, 1, false)}</td>
      <td class="num">${fmtPct(cpSummary.impliedMaePct, 2, false)}</td>
      <td class="num">${fmtPct(cpSummary.zeroBaselineMaePct, 2, false)}</td>
      <td class="num ${savClass}">${fmtPp(cpSummary.maeEdgePct, 2, true)}</td>
    </tr>`;
  }).join("");

  const siblingHasEnoughData = Boolean(
    sibling && summary.sampleCount >= 4 && sibling.summary.sampleCount >= 4
  );
  const siblingBanner = sibling
    ? siblingHasEnoughData
      ? `<div class="banner">
          <div>
            <strong>Cross-Issuer Comparison:</strong> Compare <span class="mono">${escHtml(spec.symbol)}</span> (${escHtml(spec.issuer)}) against <a href="/stocks/${encodeURIComponent(sibling.spec.symbol)}" class="mono" style="font-weight:700;">${escHtml(sibling.spec.symbol)}</a> (${escHtml(sibling.spec.issuer)}, ${escHtml(sibling.spec.dexId)}${sibling.summary.latestLiquidityUsd != null ? `, ${fmtUsd(sibling.summary.latestLiquidityUsd, true)} pool depth` : ""}).
          </div>
          <a href="/stocks/${encodeURIComponent(sibling.spec.symbol)}" class="nav-link">Inspect ${escHtml(sibling.spec.symbol)} &rarr;</a>
        </div>`
      : `<p class="metric-sub" style="margin:6px 0 14px;">
          Note: <a href="/stocks/${encodeURIComponent(sibling.spec.symbol)}" class="mono">${escHtml(sibling.spec.symbol)}</a> (${escHtml(sibling.spec.issuer)}, ${escHtml(sibling.spec.dexId)}) currently has ${sibling.summary.sampleCount} completed weekend(s); side-by-side issuer comparison is shown once both tracks have &ge;4 weekends.
        </p>`
    : "";

  const sampleNotice = !summary.hasMinimumSample
    ? `<div class="banner banner-warn">
        <div>
          <strong>Small Sample Notice:</strong> Only ${summary.sampleCount} completed weekend(s) recorded (minimum is 4 weekends before trusting accuracy stats).
        </div>
      </div>`
    : "";

  const poolTrusted = isPoolReserveTrustworthy(summary.latestLiquidityUsd);
  const basisPlausible =
    summary.avgFridayPremiumPct == null || isBasisPlausible(summary.avgFridayPremiumPct);
  const unreliableNotice = !poolTrusted
    ? `<div class="banner banner-warn">
        <div>
          <strong>No reliable pool price:</strong> CoinGecko reports less than $5,000 in pool reserves (or no reserve depth) for this pool, so weekend accuracy numbers are suppressed and any basis beyond ±20% is flagged.
        </div>
      </div>`
    : !basisPlausible
      ? `<div class="banner banner-warn">
          <div>
            <strong>Flagged basis:</strong> Friday closing basis exceeds ±20%, so observations are flagged rather than shown as valid price discovery.
          </div>
        </div>`
      : "";

  const hasPoolData = (winId: string): boolean => {
    const m = byWindow.get(winId);
    if (!m) return false;
    for (const ob of m.values()) {
      if (ob.dataStatus !== "missing_token_data") return true;
    }
    return false;
  };
  // sortedWindowIds is newest-first; any trailing all-missing_token_data rows predate the pool's first candle.
  let lastActiveIdx = -1;
  for (let i = sortedWindowIds.length - 1; i >= 0; i -= 1) {
    if (hasPoolData(sortedWindowIds[i])) {
      lastActiveIdx = i;
      break;
    }
  }
  const activeWindowIds = lastActiveIdx >= 0 ? sortedWindowIds.slice(0, lastActiveIdx + 1) : sortedWindowIds;
  const preLaunchWindowIds = lastActiveIdx >= 0 ? sortedWindowIds.slice(lastActiveIdx + 1) : [];

  const renderWindowRow = (winId: string): string => {
      const m = byWindow.get(winId)!;
      const ref = m.get("mon_pre_market") ?? m.get("mon_pre_open") ?? [...m.values()][0];
      if (!ref) return "";
      const fri = m.get("fri_after_hours");
      const sun = m.get("sun_pre_futures");
      const mon4 = m.get("mon_pre_market");
      const mon930 = m.get("mon_pre_open");

      const fmtCp = (ob: WeekendGapObservation | undefined) => {
        if (!ob) return `<span class="metric-sub">N/A</span>`;
        if (ob.dataStatus === "implausible_basis" || !isBasisPlausible(ob.fridayPremiumPct)) {
          return `<span class="pill pill-warn" title="Basis exceeds ±20% guard">Flagged</span>`;
        }
        if (ob.dataStatus === "complete") {
          return `<span class="${ob.impliedGapPct >= 0 ? "pos" : "neg"}">${fmtPct(ob.impliedGapPct)}</span> <span class="metric-sub">${ob.directionHit ? "✓" : "✕"}</span>`;
        }
        return `<span class="metric-sub">N/A</span>`;
      };

      const specialFlags = [
        ref.isEarlyClose ? `<span class="pill pill-muted">13:00 ET Close</span>` : "",
        ref.isExtendedHoliday ? `<span class="pill pill-muted">Holiday</span>` : "",
        ref.lowLiquidityWarning ? `<span class="pill pill-warn">Thin Pool/Vol</span>` : "",
      ]
        .filter(Boolean)
        .join(" ");

      return `<tr>
        <td>
          <div class="mono">${escHtml(ref.closeDateEt)} to ${escHtml(ref.openDateEt)}</div>
          <div class="metric-sub">${ref.durationHours}h ${specialFlags}</div>
        </td>
        <td class="num">${fmtUsd(ref.stockClosePrice)}</td>
        <td class="num">${fmtUsd(ref.stockOpenPrice)}</td>
        <td class="num ${ref.actualGapPct >= 0 ? "pos" : "neg"}">${fmtPct(ref.actualGapPct)}</td>
        <td class="num">${fmtCp(fri)}</td>
        <td class="num">${fmtCp(sun)}</td>
        <td class="num">${fmtCp(mon4)}</td>
        <td class="num">${fmtCp(mon930)}</td>
        <td class="num">${fmtUsd(mon930?.weekendVolumeUsd ?? ref.weekendVolumeUsd, true)}</td>
      </tr>`;
  };

  let preLaunchRowHtml = "";
  if (preLaunchWindowIds.length > 0 && lastActiveIdx >= 0) {
    const firstActiveMap = byWindow.get(sortedWindowIds[lastActiveIdx])!;
    const firstActiveRef = firstActiveMap.get("mon_pre_market") ?? firstActiveMap.get("mon_pre_open") ?? [...firstActiveMap.values()][0];
    const cutoffDate = firstActiveRef?.closeDateEt ?? sortedWindowIds[lastActiveIdx].slice(0, 10);
    const n = preLaunchWindowIds.length;
    preLaunchRowHtml = `<tr><td colspan="9" class="metric-sub" style="text-align:center;padding:12px;">No Solana pool before ${escHtml(cutoffDate)} (${n} weekend${n === 1 ? "" : "s"})</td></tr>`;
  }

  const weekendRowsHtml = activeWindowIds.map(renderWindowRow).join("") + preLaunchRowHtml;

  const liquidityRows =
    liqProfile.liquidityUsd == null
      ? `<tr>
          <td colspan="3" class="metric-sub">Trade-impact estimates require reported AMM reserve depth; CoinGecko does not report reserve depth for this order-book venue.</td>
        </tr>`
      : liqProfile.impacts
          .map(
            (imp) => `<tr>
              <td class="mono"><strong>${fmtUsd(imp.orderSizeUsd, true)} Order</strong></td>
              <td class="num">${imp.buyImpactPct != null ? fmtPct(imp.buyImpactPct, 2, false) : "Not reported"}</td>
              <td class="num">${imp.sellImpactPct != null ? fmtPct(imp.sellImpactPct, 2, false) : "Not reported"}</td>
            </tr>`
          )
          .join("");

  const bodyHtml = `
    <div style="margin-bottom:10px;"><a href="/">&larr; Back to Leaderboard</a></div>
    <h1>${escHtml(spec.symbol)} — ${escHtml(spec.companyName)} (${escHtml(spec.underlying)})</h1>
    <p class="lead">
      Issuer: <strong>${escHtml(spec.issuer)}</strong> · Venue: <span class="mono">${escHtml(spec.dexId)}</span>
    </p>
    ${sampleNotice}
    ${unreliableNotice}
    ${siblingBanner}

    <section aria-label="Pre-market checkpoint summary" class="grid-cards">
      <div class="card">
        <div class="metric-label">Mon 04:00 ET Direction Right</div>
        <div class="metric-val">${poolTrusted && basisPlausible ? fmtPct(summary.directionHitRate, 1, false) : "—"}</div>
        <div class="metric-sub">${poolTrusted && basisPlausible ? `${summary.sampleCount} completed weekends` : "No reliable pool price"}</div>
      </div>
      <div class="card">
        <div class="metric-label">Solana Average Miss</div>
        <div class="metric-val">${poolTrusted && basisPlausible ? fmtPct(summary.impliedMaePct, 2, false) : "—"}</div>
        <div class="metric-sub">${poolTrusted && basisPlausible ? `"No change" miss: ${fmtPct(summary.zeroBaselineMaePct, 2, false)}` : "Suppressed until pool is reliable"}</div>
      </div>
      <div class="card">
        <div class="metric-label">Better Than "No Change" By</div>
        <div class="metric-val ${edgeClass}">${poolTrusted && basisPlausible ? fmtPp(summary.maeEdgePct, 2, true) : "—"}</div>
        <div class="metric-sub">Positive means closer than guessing 0%</div>
      </div>
      <div class="card">
        <div class="metric-label">Pool Depth &amp; Weekend Vol</div>
        <div class="metric-val">${summary.latestLiquidityUsd != null ? fmtUsd(summary.latestLiquidityUsd, true) : "Not reported"}</div>
        <div class="metric-sub">Avg weekend volume: ${fmtUsd(summary.avgWeekendVolumeUsd, true)}</div>
      </div>
    </section>

    <h2>When Did Solana Know? (All Four Checkpoints for ${escHtml(spec.symbol)})</h2>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Checkpoint</th>
            <th class="num">Weekends</th>
            <th class="num">Direction Right</th>
            <th class="num">Solana Avg Miss</th>
            <th class="num">"No Change" Miss</th>
            <th class="num">Better Than "No Change" By (pp)</th>
          </tr>
        </thead>
        <tbody>
          ${cpBreakdownRows}
        </tbody>
      </table>
    </div>

    <h2>Weekend Liquidity &amp; Order Impact</h2>
    <div class="banner">
      <div>
        <strong>${escHtml(liqProfile.warningText)}</strong>
        <div class="metric-sub" style="margin-top:4px;">${escHtml(liqProfile.sourceNote)} · Data by CoinGecko API</div>
      </div>
      <span class="mono" style="font-weight:700;">${liqProfile.liquidityUsd != null ? `Pool: ${fmtUsd(liqProfile.liquidityUsd, true)}` : "Reserve depth not reported"}</span>
    </div>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Hypothetical Weekend Order Size</th>
            <th class="num">Estimated Buy Impact</th>
            <th class="num">Estimated Sell Impact</th>
          </tr>
        </thead>
        <tbody>
          ${liquidityRows}
        </tbody>
      </table>
    </div>

    <h2>Weekend-by-Weekend Gap History (Mon 04:00 ET vs Actual Open)</h2>
    <div class="chart-box">
      ${renderStockGapChartSvg(spec.symbol, observations)}
      <div class="chart-caption">
        <span>Each bar pair compares Solana's 04:00 ET pre-market read against Wall Street's 09:30 ET Monday opening gap</span>
        <span>Zero lookahead · Data by CoinGecko API</span>
      </div>
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Weekend Window (ET)</th>
            <th class="num">Fri Close</th>
            <th class="num">Mon Open</th>
            <th class="num">Actual Gap</th>
            <th class="num">Fri 20:00</th>
            <th class="num">Sun 18:00</th>
            <th class="num">Mon 04:00</th>
            <th class="num">Mon 09:30</th>
            <th class="num">Wkd Vol</th>
          </tr>
        </thead>
        <tbody>
          ${weekendRowsHtml || '<tr><td colspan="9">No weekend records found yet.</td></tr>'}
        </tbody>
      </table>
    </div>

    <div class="card" style="margin-bottom:20px;">
      <h3 style="margin-top:0;">Embed Live Widget</h3>
      <p class="metric-sub" style="margin:0 0 8px;">Drop this live quote badge into any Substack, blog, or newsletter (auto-updates with latest Solana gap):</p>
      <pre style="white-space:pre-wrap;font-size:0.8rem;background:var(--surface-alt);padding:10px;border-radius:6px;overflow-x:auto;">&lt;iframe src="${escHtml((input.origin ?? "https://weekend-tape.vercel.app").replace(/\/$/, ""))}/embed/${escHtml(spec.symbol)}" title="Weekend Tape ${escHtml(spec.symbol)}" width="460" height="84" style="border:0;max-width:100%"&gt;&lt;/iframe&gt;</pre>
      <p class="metric-sub" style="margin:8px 0 0;"><a href="/widget">Live preview, dark theme and the script version</a></p>
    </div>

    <div class="card">
      <h3>Details</h3>
      <p class="metric-sub" style="margin:0 0 6px;">
        <strong>Average Friday closing gap (basis):</strong> <strong class="mono">${basisPlausible ? fmtPct(summary.avgFridayPremiumPct, 2, true) : "Flagged (>±20%)"}</strong> — average Friday token-to-stock difference, subtracted from weekend moves so steady token premiums are not mistaken for Monday news.
      </p>
      <p class="metric-sub" style="margin:0 0 6px;">
        <strong>Contract addresses:</strong> Mint: <span class="mono">${escHtml(spec.mint)}</span> · Pool: <span class="mono">${escHtml(spec.poolAddress)}</span>
      </p>
      <p class="metric-sub" style="margin:0;">
        <strong>Statistical detail:</strong> Correlation (Pearson r at active checkpoint): <strong class="mono">${fmtNum(summary.pearsonR, 2)}</strong> · Direction hits when using last hourly trade instead of 4h average: <strong class="mono">${fmtPct(summary.lastTradeHitRate, 1, false)}</strong>.
      </p>
    </div>
  `;

  return renderPageShell({
    title: spec.symbol,
    activeNav: "home",
    bodyHtml,
  });
}
