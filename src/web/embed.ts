import type { LiveTokenTapeRow } from "../sync/backfill.js";
import { escHtml, fmtPct, fmtUsd, formatHumanDay } from "./layout.js";

export function renderEmbedCardHtml(options: {
  row: LiveTokenTapeRow | null;
  symbol: string;
  headlineGapPct: number | null;
  headlineClose: number | null;
  headlineTokenPrice: number | null;
  /** Between weekends: the last scored Monday (Solana's 04:00 ET reading is the headline gap). */
  lastCall?: { openDateEt: string; actualGapPct: number } | null;
  theme?: "light" | "dark";
  baseOrigin?: string;
}): string {
  const dark = options.theme === "dark";
  const bg = dark ? "#14181f" : "#ffffff";
  const fg = dark ? "#f5f4ef" : "#16181d";
  const muted = dark ? "#9ea6b3" : "#525866";
  const border = dark ? "#2a313d" : "#dad5c9";
  const origin = options.baseOrigin ?? "";
  const gap = options.row?.liveImpliedGapPct ?? options.headlineGapPct;
  const gapStr = gap != null ? fmtPct(gap, 2, true) : "N/A";
  const gapColor = gap == null ? muted : gap >= 0 ? (dark ? "#4cc38a" : "#126b3d") : dark ? "#ff7a6b" : "#b42318";
  const priceStr = fmtUsd(options.row?.tokenPriceUsd ?? options.headlineTokenPrice);
  const closeStr = fmtUsd(options.row?.lastStockClose ?? options.headlineClose);
  const last = options.lastCall ?? null;
  const titleHtml = last
    ? `${escHtml(options.symbol)} <span class="wt-long">last </span>Monday call`
    : `${escHtml(options.symbol)} implied <span class="wt-long">Monday </span>open`;
  const subText = last
    ? `${formatHumanDay(last.openDateEt)}: Solana at 04:00 ET · opened ${fmtPct(last.actualGapPct, 2, true)}`
    : `Solana ${priceStr} · US close ${closeStr}`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Weekend Tape Widget — ${escHtml(options.symbol)}</title>
  <style>
    * { box-sizing: border-box; }
    html, body { margin: 0; overflow: hidden; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: transparent; color: ${fg}; }
    .wt-card {
      background: ${bg};
      border: 1px solid ${border};
      border-radius: 10px;
      padding: 9px 13px;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .wt-row { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; min-width: 0; }
    .wt-cut { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .wt-title { font-size: 0.96rem; font-weight: 700; line-height: 1.25; }
    .wt-gap { flex: none; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 1.05rem; font-weight: 750; color: ${gapColor}; }
    .wt-sub { font-size: 0.78rem; line-height: 1.25; color: ${muted}; }
    .wt-sub a { color: ${muted}; text-decoration: underline; }
    .wt-sub .wt-src { flex: none; }
    @media (max-width: 340px) { .wt-long { display: none; } .wt-card { padding: 9px 10px; } }
  </style>
</head>
<body>
  <div class="wt-card">
    <div class="wt-row">
      <span class="wt-title wt-cut">${titleHtml}</span>
      <span class="wt-gap">${escHtml(gapStr)}</span>
    </div>
    <div class="wt-sub wt-cut">${escHtml(subText)}</div>
    <div class="wt-row wt-sub">
      <a class="wt-cut" href="${escHtml(origin)}/stocks/${encodeURIComponent(options.symbol)}" target="_blank" rel="noopener">Weekend Tape · full tape</a>
      <span class="wt-src">Data by CoinGecko API</span>
    </div>
  </div>
</body>
</html>`;
}

export function renderEmbedScriptJs(): string {
  return `(function () {
  var nodes = document.querySelectorAll(".weekend-tape-widget");
  var current = document.currentScript;
  var origin = current && current.src ? new URL(current.src).origin : "";
  for (var i = 0; i < nodes.length; i++) {
    var el = nodes[i];
    if (el.dataset.wtLoaded === "1") continue;
    el.dataset.wtLoaded = "1";
    var sym = el.getAttribute("data-symbol") || "TSLAx";
    var theme = el.getAttribute("data-theme") || "light";
    var iframe = document.createElement("iframe");
    iframe.src = origin + "/embed/" + encodeURIComponent(sym) + "?theme=" + encodeURIComponent(theme);
    iframe.title = "Weekend Tape live implied open for " + sym;
    iframe.style.width = "100%";
    iframe.style.maxWidth = "460px";
    iframe.style.height = "84px";
    iframe.style.border = "0";
    iframe.style.overflow = "hidden";
    el.appendChild(iframe);
  }
})();
`;
}
