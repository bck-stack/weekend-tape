import { CHECKPOINT_IDS, CHECKPOINT_LABELS, type WeekendGapObservation } from "../metrics/engine.js";
import type { LiveTapeSnapshot } from "../sync/backfill.js";
import { escHtml, fmtPct, fmtUsd, formatHumanDay, formatWindowId, renderPageShell } from "./layout.js";

/** The checkpoint the board scores: the last Solana reading before US pre-market opens. */
export const BOARD_CHECKPOINT = "mon_pre_market" as const;

export interface MondayScore {
  windowId: string;
  calls: number;
  hits: number;
  rows: WeekendGapObservation[];
}

export function scoreLastMonday(snapshot: LiveTapeSnapshot): MondayScore | null {
  if (!snapshot.lastCompletedWindowId) return null;
  const rows = snapshot.lastCompletedObservations
    .filter((o) => o.checkpoint === BOARD_CHECKPOINT && o.dataStatus === "complete" && !o.lowLiquidityWarning)
    .sort((a, b) => a.symbol.localeCompare(b.symbol));
  if (!rows.length) return null;
  return {
    windowId: snapshot.lastCompletedWindowId,
    calls: rows.length,
    hits: rows.filter((r) => r.directionHit).length,
    rows,
  };
}

function countdownHtml(targetMs: number, label: string, nowMs: number): string {
  return `<div class="card" style="margin-bottom:16px;text-align:center;">
      <p class="metric-sub" style="margin:0;">${escHtml(label)}</p>
      <p class="mono" id="countdown" data-target="${targetMs}" style="font-size:2.4rem;font-weight:800;margin:6px 0 0;">${escHtml(
        formatCountdown(targetMs - nowMs)
      )}</p>
    </div>
    <script>
      (function () {
        var el = document.getElementById("countdown");
        var target = Number(el.getAttribute("data-target"));
        function fmt(ms) {
          if (ms <= 0) return "now";
          var s = Math.floor(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
          return (d ? d + "d " : "") + String(h).padStart(2, "0") + "h " + String(m).padStart(2, "0") + "m " + String(sec).padStart(2, "0") + "s";
        }
        function tick() { el.textContent = fmt(target - Date.now()); if (target - Date.now() <= 0) { setTimeout(function () { location.reload(); }, 60000); return; } setTimeout(tick, 1000); }
        tick();
      })();
    </script>`;
}

export function formatCountdown(ms: number): string {
  if (ms <= 0) return "now";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${d ? `${d}d ` : ""}${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m ${String(sec).padStart(2, "0")}s`;
}

function liveCallsHtml(snapshot: LiveTapeSnapshot): string {
  const reliable = snapshot.rows.filter((r) => r.priceReliable && r.liveImpliedGapPct !== null);
  const up = reliable.filter((r) => (r.liveImpliedGapPct ?? 0) > 0).length;
  const down = reliable.filter((r) => (r.liveImpliedGapPct ?? 0) < 0).length;
  const rows = snapshot.rows
    .map((r) => {
      const call =
        !r.priceReliable || r.liveImpliedGapPct === null
          ? `<td colspan="3" class="metric-sub">No reliable pool price${r.priceFlagReason ? ` (${escHtml(r.priceFlagReason)})` : ""}</td>`
          : `<td class="num">${fmtUsd(r.liveImpliedOpen)}</td><td class="num ${r.liveImpliedGapPct >= 0 ? "pos" : "neg"}">${fmtPct(
              r.liveImpliedGapPct
            )}</td><td>${r.lowLiquidityWarning ? '<span class="pill pill-warn">Thin</span>' : ""}</td>`;
      return `<tr><td><a href="/stocks/${encodeURIComponent(r.symbol)}" class="mono" style="font-weight:700;">${escHtml(
        r.symbol
      )}</a> <span class="metric-sub">${escHtml(r.underlying)}</span></td><td class="num hide-sm">${fmtUsd(r.lastStockClose)}</td>${call}</tr>`;
    })
    .join("");
  return `<div class="card" style="margin-bottom:16px;">
      <h2 style="margin-top:0;">Solana's call for Monday's open</h2>
      <p class="lead" style="margin:0 0 10px;">Right now Solana pools point <strong>${up} up</strong> and <strong>${down} down</strong>. The implied open is Friday's close moved by the pool's change since Friday's close, with Friday's basis removed.</p>
      <div style="overflow-x:auto;"><table>
        <thead><tr><th>Token</th><th class="num hide-sm">Friday close</th><th class="num">Solana-implied open</th><th class="num">Implied gap</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      <p class="metric-sub" style="margin:8px 0 0;">Live from CoinGecko pool prices, refreshed every 15 minutes. Scored automatically against the real open; the result appears here after Monday 09:30 ET.</p>
    </div>`;
}

function scoreHtml(score: MondayScore, origin: string): string {
  const knew = score.hits / score.calls >= 0.5;
  const headline = `Solana ${knew ? "knew" : "missed"}: ${score.hits} of ${score.calls} right on direction`;
  const noteUrl = `${origin}/notes/${encodeURIComponent(score.windowId)}`;
  const shareText = `${headline} for the ${formatWindowId(score.windowId)} Monday open, read from tokenized stocks on Solana before US pre-market. #Solana @coingecko`;
  const rows = score.rows
    .map(
      (o) => `<tr><td class="mono" style="font-weight:700;">${escHtml(o.symbol)}</td><td class="num ${o.impliedGapPct >= 0 ? "pos" : "neg"}">${fmtPct(
        o.impliedGapPct
      )}</td><td class="num ${o.actualGapPct >= 0 ? "pos" : "neg"}">${fmtPct(o.actualGapPct)}</td><td class="num">${fmtPct(
        o.absErrorPct,
        2,
        false
      )}</td><td>${o.directionHit ? '<span class="pill pill-good">✓ right way</span>' : '<span class="pill pill-bad">✗ wrong way</span>'}</td></tr>`
    )
    .join("");
  return `<div class="card" style="margin-bottom:16px;">
      <h2 style="margin-top:0;">${escHtml(headline)}</h2>
      <p class="metric-sub" style="margin:0 0 10px;">Weekend ${escHtml(formatWindowId(score.windowId))} · Solana's reading at Mon 04:00 ET against the 09:30 ET open · pools with a reliable price only</p>
      <div style="overflow-x:auto;"><table>
        <thead><tr><th>Token</th><th class="num">Solana said</th><th class="num">Opened</th><th class="num">Miss</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      <p style="margin:12px 0 0;display:flex;gap:10px;flex-wrap:wrap;">
        <a class="btn" href="https://x.com/intent/post?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(noteUrl)}" target="_blank" rel="noopener">Share on X</a>
        <a class="btn" href="/notes/${encodeURIComponent(score.windowId)}">Monday note</a>
        <a class="btn" href="/notes/${encodeURIComponent(score.windowId)}/card.png">Share card PNG</a>
      </p>
    </div>`;
}

export interface WeekendPathPoint {
  /** Hours after Friday's close. */
  h: number;
  /** Implied gap: pool price over Friday's closing pool price, minus one. */
  g: number;
}

/** Hourly implied-gap path from Friday's close to Monday's open, from closed candles only. */
export function weekendPath(
  candles: Array<{ timestampSec: number; close: number }>,
  obs: Pick<WeekendGapObservation, "closeUtcMs" | "openUtcMs" | "tokenFriClosePrice">
): WeekendPathPoint[] {
  const closeSec = obs.closeUtcMs / 1000;
  const openSec = obs.openUtcMs / 1000;
  return candles
    .filter((c) => c.timestampSec >= closeSec && c.timestampSec + 3600 <= openSec && c.close > 0)
    .map((c) => ({ h: (c.timestampSec + 3600 - closeSec) / 3600, g: c.close / obs.tokenFriClosePrice - 1 }));
}

function animatedPathSvg(path: WeekendPathPoint[], obs: WeekendGapObservation, index: number): string {
  const W = 300;
  const H = 130;
  const padX = 8;
  const padY = 12;
  const hours = Math.max(1, (obs.openUtcMs - obs.closeUtcMs) / 3_600_000);
  const values = [0, obs.actualGapPct, ...path.map((p) => p.g)];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 0.01;
  const x = (h: number) => padX + ((W - 2 * padX) * Math.min(h, hours)) / hours;
  const y = (g: number) => padY + (H - 2 * padY) * (1 - (g - lo) / span);
  const pts = [`${x(0).toFixed(1)},${y(0).toFixed(1)}`, ...path.map((p) => `${x(p.h).toFixed(1)},${y(p.g).toFixed(1)}`)].join(" ");
  const delay = (index * 0.35).toFixed(2);
  const color = obs.directionHit ? "var(--good)" : "var(--bad)";
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${escHtml(obs.symbol)} weekend path: Solana ${fmtPct(
    path.length ? path[path.length - 1].g : 0
  )} before the open, opened ${fmtPct(obs.actualGapPct)}" style="width:100%;height:auto;display:block;">
      <line x1="${padX}" x2="${W - padX}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" stroke="var(--border)" stroke-dasharray="3 3"/>
      <polyline class="wpath" style="animation-delay:${delay}s" pathLength="1" points="${pts}" fill="none" stroke="var(--ink)" stroke-width="2"/>
      <circle class="wopen" style="animation-delay:${(Number(delay) + 2.2).toFixed(2)}s" cx="${x(hours).toFixed(1)}" cy="${y(
        obs.actualGapPct
      ).toFixed(1)}" r="5" fill="${color}"/>
    </svg>`;
}

function weekendAnimationHtml(score: MondayScore, paths: Record<string, WeekendPathPoint[]>): string {
  const cards = score.rows
    .filter((o) => (paths[o.symbol] ?? []).length > 1)
    .map(
      (o, i) => `<div class="card" style="margin:0;padding:10px;">
          <p style="margin:0 0 4px;"><span class="mono" style="font-weight:700;">${escHtml(o.symbol)}</span> <span class="metric-sub">opened</span> <strong class="${
            o.actualGapPct >= 0 ? "pos" : "neg"
          }">${fmtPct(o.actualGapPct)}</strong> ${o.directionHit ? "✓" : "✗"}</p>
          ${animatedPathSvg(paths[o.symbol], o, i)}
        </div>`
    )
    .join("");
  if (!cards) return "";
  return `<h2>The weekend, hour by hour</h2>
      <p class="metric-sub" style="margin:0 0 10px;">The line is Solana's implied gap from Friday's close to Monday's open, one point per hour; the dot is where the stock really opened (green: Solana pointed the right way at Mon 04:00 ET).</p>
      <style>
        .wpath { stroke-dasharray: 1; stroke-dashoffset: 1; animation: wdraw 2.2s ease-out forwards; }
        .wopen { opacity: 0; animation: wpop 0.4s ease-out forwards; }
        @keyframes wdraw { to { stroke-dashoffset: 0; } }
        @keyframes wpop { from { opacity: 0; } to { opacity: 1; } }
        @media (prefers-reduced-motion: reduce) { .wpath { animation: none; stroke-dashoffset: 0; } .wopen { animation: none; opacity: 1; } }
      </style>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin-bottom:16px;">${cards}</div>`;
}

export interface BigCall {
  symbol: string;
  windowId: string;
  actualGapPct: number;
  byCheckpoint: WeekendGapObservation[];
}

/** The largest Monday gaps on record (reliable pools only), with what Solana said at each checkpoint. */
export function biggestWeekendCalls(gaps: WeekendGapObservation[], limit = 8): BigCall[] {
  const usable = gaps.filter((g) => g.dataStatus === "complete" && !g.lowLiquidityWarning);
  const byKey = new Map<string, WeekendGapObservation[]>();
  for (const g of usable) {
    const key = `${g.windowId}|${g.symbol}`;
    const list = byKey.get(key) ?? [];
    list.push(g);
    byKey.set(key, list);
  }
  return [...byKey.values()]
    .filter((list) => list.some((g) => g.checkpoint === BOARD_CHECKPOINT))
    .map((list) => ({
      symbol: list[0].symbol,
      windowId: list[0].windowId,
      actualGapPct: list[0].actualGapPct,
      byCheckpoint: CHECKPOINT_IDS.map((id) => list.find((g) => g.checkpoint === id)).filter(
        (g): g is WeekendGapObservation => Boolean(g)
      ),
    }))
    .sort((a, b) => Math.abs(b.actualGapPct) - Math.abs(a.actualGapPct))
    .slice(0, limit);
}

function biggestCallsHtml(calls: BigCall[]): string {
  if (!calls.length) return "";
  const cards = calls
    .map((c) => {
      const ladder = c.byCheckpoint
        .map(
          (g) =>
            `<li><span class="metric-sub">${escHtml(CHECKPOINT_LABELS[g.checkpoint])}</span> <span class="num ${
              g.impliedGapPct >= 0 ? "pos" : "neg"
            }">${fmtPct(g.impliedGapPct)}</span> ${g.directionHit ? "✓" : "✗"}</li>`
        )
        .join("");
      return `<div class="card" style="margin:0;">
          <p style="margin:0;"><a href="/stocks/${encodeURIComponent(c.symbol)}" class="mono" style="font-weight:700;">${escHtml(
            c.symbol
          )}</a> <span class="metric-sub">${escHtml(formatWindowId(c.windowId))}</span></p>
          <p style="margin:4px 0 8px;">Opened <strong class="${c.actualGapPct >= 0 ? "pos" : "neg"}">${fmtPct(c.actualGapPct)}</strong></p>
          <ul style="list-style:none;margin:0;padding:0;font-size:0.88rem;line-height:1.7;">${ladder}</ul>
          <p style="margin:8px 0 0;"><a href="/notes/${encodeURIComponent(c.windowId)}">Monday note</a></p>
        </div>`;
    })
    .join("");
  return `<h2>Biggest Monday gaps on record, and what Solana said</h2>
      <p class="metric-sub" style="margin:0 0 10px;">The largest opening gaps among pools with a reliable price; ✓ means Solana already pointed the right way at that checkpoint. News releases on weekdays are on <a href="/events">Events</a>.</p>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:16px;">${cards}</div>`;
}

export interface SealView {
  windowId: string;
  checkpointLabel: string;
  checkpointUtc: string;
  sealedAt: string;
  mondayOpenUtc: string;
  signature: string;
  explorerUrl: string;
  sha256: string;
  payloadUrl: string;
  readings: number;
}

function sealTime(iso: string): string {
  const d = new Date(iso);
  return `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function sealsHtml(seals: SealView[]): string {
  if (seals.length === 0) return "";
  const rows = seals
    .map(
      (s) => `<tr>
        <td>${s.checkpointLabel}</td>
        <td>${sealTime(s.sealedAt)}</td>
        <td>${s.readings}</td>
        <td><a href="${s.explorerUrl}" rel="noopener">${s.signature.slice(0, 8)}…</a></td>
        <td><a href="${s.payloadUrl}"><code>${s.sha256.slice(0, 12)}…</code></a></td>
      </tr>`
    )
    .join("");
  const open = sealTime(seals[0].mondayOpenUtc);
  return `<div class="card">
      <h2 style="margin-top:0;">Sealed on Solana before the open</h2>
      <p style="margin-top:0;">At each checkpoint the readings above are written to Solana as a Memo holding the SHA-256 of the exact JSON linked here, before Monday's open (${open}). The reading cannot be changed after the open without the hash breaking. Check one: <code>npm run verify-seal -- &lt;transaction&gt;</code>.</p>
      <div class="table-wrap"><table>
        <thead><tr><th>Checkpoint</th><th>Sealed</th><th>Stocks</th><th>Solana transaction</th><th>SHA-256 of the reading</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    </div>`;
}

export function renderMondayBoardPage(
  snapshot: LiveTapeSnapshot,
  origin: string,
  nowMs = Date.now(),
  allGaps: WeekendGapObservation[] = [],
  paths: Record<string, WeekendPathPoint[]> = {},
  seals: SealView[] = []
): string {
  const score = scoreLastMonday(snapshot);
  const weekend = snapshot.mode === "weekend_live";
  const top = weekend
    ? countdownHtml(snapshot.window.openUtcMs, `Wall Street opens ${formatHumanDay(snapshot.window.openDateEt)}, 09:30 ET, in`, nowMs) +
      liveCallsHtml(snapshot)
    : countdownHtml(snapshot.window.closeUtcMs, `Wall Street closes for the weekend ${formatHumanDay(snapshot.window.closeDateEt)}${snapshot.window.isEarlyClose ? ", 13:00 ET (early close)," : ", 16:00 ET,"} in`, nowMs);
  const body = `
      <h1>Monday Call</h1>
      <p class="lead">While US exchanges are shut, tokenized stocks keep trading on Solana. This board shows what those pools say Monday's open will be, then scores the call against the real open.</p>
      ${top}
      ${sealsHtml(seals)}
      ${score ? scoreHtml(score, origin) : '<div class="card"><p style="margin:0;">No scored Monday yet.</p></div>'}
      ${score ? weekendAnimationHtml(score, paths) : ""}
      ${biggestCallsHtml(biggestWeekendCalls(allGaps))}
  `;
  return renderPageShell({
    title: "Monday Call",
    activeNav: "monday",
    bodyHtml: body,
    ogImageUrl: score ? `${origin}/notes/${encodeURIComponent(score.windowId)}/card.png` : null,
    ogDescription: score
      ? `Solana got ${score.hits} of ${score.calls} Monday opens right on direction before US pre-market.`
      : null,
  });
}
