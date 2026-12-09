export function escHtml(value: string | number | null | undefined): string {
  const s = value == null ? "" : String(value);
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function fmtPct(decimal: number | null | undefined, digits = 2, signed = true): string {
  if (decimal == null || !Number.isFinite(decimal)) return "N/A";
  // Round first so tiny values print as 0.00%, never -0.00% or +0.00%.
  const pct = Number((decimal * 100).toFixed(digits)) || 0;
  const sign = signed && pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(digits)}%`;
}

/** Difference between two percentages, in percentage points ("+0.59 pp"). */
export function fmtPp(decimal: number | null | undefined, digits = 2, signed = true): string {
  if (decimal == null || !Number.isFinite(decimal)) return "N/A";
  const pts = Number((decimal * 100).toFixed(digits)) || 0;
  const sign = signed && pts > 0 ? "+" : "";
  return `${sign}${pts.toFixed(digits)} pp`;
}

export function fmtUsd(val: number | null | undefined, compact = false): string {
  if (val == null || !Number.isFinite(val)) return "N/A";
  if (compact) {
    if (Math.abs(val) >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
    if (Math.abs(val) >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  }
  return `$${val.toFixed(2)}`;
}

export function fmtNum(val: number | null | undefined, digits = 2): string {
  if (val == null || !Number.isFinite(val)) return "N/A";
  return val.toFixed(digits);
}

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatHumanUtc(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const d = new Date(ms);
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]}, ${hh}:${mm} UTC`;
}

/** "2026-12-04" -> "Fri 4 Dec" (calendar date, no time zone shift). */
export function formatHumanDay(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || "");
  if (!m) return ymd;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return `${days[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]}`;
}

/** "2026-11-27_to_2026-11-30" -> "Fri 27 Nov – Mon 30 Nov". */
export function formatWindowId(id: string | null | undefined): string {
  const parts = (id || "").split("_to_");
  if (parts.length !== 2) return id || "";
  return `${formatHumanDay(parts[0])} – ${formatHumanDay(parts[1])}`;
}

/** Inline icon so browsers do not request /favicon.ico on every page. */
export const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#0f5c4d"/><path d="M6 22l6-7 5 4 9-10" stroke="#fff" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

/** HTML body for a 404, in the site's own page shell. */
export function renderNotFoundPage(title: string, message: string): string {
  return renderPageShell({
    title,
    activeNav: "home",
    bodyHtml: `<section class="card" style="margin-top:8px;"><h1 style="margin-top:0;">${escHtml(title)}</h1><p>${escHtml(message)}</p><p><a href="/">Back to the leaderboard</a> · <a href="/notes">Monday notes</a></p></section>`,
  });
}

export function renderPageShell(options: {
  title: string;
  activeNav: "home" | "overnight" | "events" | "live" | "monday" | "notes" | "methodology" | "widget";
  bodyHtml: string;
  ogImageUrl?: string | null;
  ogDescription?: string | null;
  /** Public origin (https://host). Relative preview images are made absolute with it. */
  origin?: string;
}): string {
  const ogImage =
    options.ogImageUrl && options.ogImageUrl.startsWith("/") && options.origin
      ? `${options.origin}${options.ogImageUrl}`
      : options.ogImageUrl;
  const navItem = (href: string, label: string, key: "home" | "overnight" | "events" | "live" | "monday" | "notes" | "methodology") => {
    const active = options.activeNav === key;
    return `<a href="${href}" class="nav-link${active ? " active" : ""}"${active ? ' aria-current="page"' : ""}>${escHtml(label)}</a>`;
  };

  const desc =
    options.ogDescription ||
    "Solana tokenized stocks price Wall Street news when US markets are closed. Track when Solana sees Monday opening gaps first.";
  const metaTags = ogImage
    ? `
  <meta name="description" content="${escHtml(desc)}" />
  <meta property="og:title" content="${escHtml(options.title)} — Weekend Tape" />
  <meta property="og:description" content="${escHtml(desc)}" />
  <meta property="og:image" content="${escHtml(ogImage ?? "")}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escHtml(options.title)} — Weekend Tape" />
  <meta name="twitter:description" content="${escHtml(desc)}" />
  <meta name="twitter:image" content="${escHtml(ogImage ?? "")}" />`
    : `
  <meta name="description" content="${escHtml(desc)}" />`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escHtml(options.title)} — Weekend Tape</title>${metaTags}
  <link rel="icon" href="data:image/svg+xml,${encodeURIComponent(FAVICON_SVG)}" />
  <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
  <style>
    :root {
      --bg: #f6f4ef;
      --surface: #ffffff;
      --surface-alt: #efece4;
      --ink: #16181d;
      --muted: #525866;
      --border: #dad5c9;
      --accent: #0f5c4d;
      --accent-soft: #e4f1ed;
      --warn: #8c4b00;
      --warn-bg: #fff3db;
      --bad: #a62626;
      --bad-bg: #fdeaea;
      --good: #126b3d;
      --good-bg: #e7f6ed;
      --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      --sans: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: var(--sans);
      background: var(--bg);
      color: var(--ink);
      line-height: 1.5;
    }
    a { color: var(--accent); text-decoration: none; }
    a:hover, a:focus-visible { text-decoration: underline; }
    a:focus-visible, button:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .skip-link {
      position: absolute;
      left: -9999px;
      top: 0;
      background: var(--ink);
      color: #fff;
      padding: 8px 12px;
      z-index: 100;
    }
    .skip-link:focus { left: 8px; top: 8px; }
    header.topbar {
      background: var(--surface);
      border-bottom: 1px solid var(--border);
      position: sticky;
      top: 0;
      z-index: 20;
    }
    .wrap { max-width: 1180px; margin: 0 auto; padding: 0 16px; }
    .topbar-inner {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding-top: 12px;
      padding-bottom: 12px;
    }
    .brand {
      display: flex;
      align-items: baseline;
      gap: 10px;
      color: var(--ink);
      font-weight: 750;
      letter-spacing: -0.02em;
      font-size: 1.15rem;
    }
    .brand-tag {
      font-size: 0.72rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--accent);
      background: var(--accent-soft);
      padding: 2px 7px;
      border-radius: 4px;
    }
    nav { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .nav-link {
      padding: 6px 11px;
      border-radius: 6px;
      font-size: 0.9rem;
      font-weight: 600;
      color: var(--muted);
    }
    .nav-link.active {
      background: var(--ink);
      color: #fff;
    }
    .tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin: 12px 0 14px;
    }
    .tab-link {
      padding: 7px 12px;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--muted);
      font-size: 0.86rem;
      font-weight: 650;
    }
    .tab-link.active {
      background: var(--accent);
      border-color: var(--accent);
      color: #fff;
    }
    main { padding: 22px 0 44px; }
    h1 { font-size: 1.75rem; letter-spacing: -0.02em; margin: 0 0 8px; line-height: 1.22; }
    h2 { font-size: 1.22rem; margin: 26px 0 8px; letter-spacing: -0.01em; }
    h3 { font-size: 1.05rem; margin: 0 0 8px; }
    .lead { color: var(--muted); margin: 0 0 18px; max-width: 74ch; }
    .grid-cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 12px;
      margin: 16px 0 22px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 14px 16px;
    }
    .metric-label { font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); font-weight: 650; }
    .metric-val { font-size: 1.5rem; font-weight: 750; font-family: var(--mono); margin-top: 4px; }
    .metric-sub { font-size: 0.82rem; color: var(--muted); margin-top: 4px; }
    .banner {
      background: var(--surface);
      border: 1px solid var(--border);
      border-left: 4px solid var(--accent);
      border-radius: 8px;
      padding: 12px 15px;
      margin: 14px 0;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }
    .banner-warn { border-left-color: var(--warn); background: var(--warn-bg); }
    .pill {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 0.76rem;
      font-weight: 650;
      font-family: var(--mono);
      white-space: nowrap;
    }
    .pill-good { background: var(--good-bg); color: var(--good); }
    .pill-bad { background: var(--bad-bg); color: var(--bad); }
    .pill-warn { background: var(--warn-bg); color: var(--warn); }
    .pill-muted { background: var(--surface-alt); color: var(--muted); }
    .table-wrap {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      overflow-x: auto;
      margin-bottom: 20px;
      -webkit-overflow-scrolling: touch;
    }
    table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
    th, td { padding: 10px 12px; text-align: left; border-bottom: 1px solid var(--border); }
    th {
      background: var(--surface-alt);
      font-size: 0.78rem;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      color: var(--muted);
      font-weight: 700;
      white-space: nowrap;
    }
    td.num, th.num { text-align: right; font-family: var(--mono); }
    tr:last-child td { border-bottom: none; }
    .chart-box {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 14px 16px;
      margin-bottom: 22px;
    }
    .tbl-scroll { overflow-x: auto; }
    .robust-table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
    .robust-table th { text-align: left; font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.03em; color: var(--muted, #6b7280); padding: 6px 8px; border-bottom: 1px solid var(--border, #e5e7eb); }
    .robust-table td { padding: 8px; border-bottom: 1px solid var(--border, #e5e7eb); white-space: nowrap; }
    .robust-table td.num { font-variant-numeric: tabular-nums; }
    .chart-caption {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px;
      font-size: 0.8rem;
      color: var(--muted);
      margin-top: 8px;
    }
    .btn {
      display: inline-block;
      background: var(--accent);
      color: #fff;
      border: none;
      border-radius: 6px;
      padding: 8px 14px;
      font-weight: 650;
      font-size: 0.88rem;
      cursor: pointer;
    }
    .mono { font-family: var(--mono); }
    .pos { color: var(--good); font-weight: 650; }
    .neg { color: var(--bad); font-weight: 650; }
    footer.site-footer {
      border-top: 1px solid var(--border);
      padding: 20px 0 32px;
      font-size: 0.85rem;
      color: var(--muted);
    }
    .footer-inner {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 12px;
    }
    .hero-ladder-mobile { display: none; }
    .hero-ladder-mobile-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 0.85rem;
      color: var(--muted);
      margin-bottom: 10px;
    }
    .mobile-ladder-row {
      padding: 10px 0;
      border-top: 1px solid var(--border);
    }
    .mobile-ladder-top {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
      font-size: 1rem;
    }
    .mobile-ladder-title { font-weight: 700; color: var(--ink); }
    .mobile-ladder-pct { font-family: var(--mono); font-weight: 750; font-size: 1.15rem; color: var(--ink); }
    .mobile-ladder-track {
      position: relative;
      height: 14px;
      background: var(--surface-alt);
      border-radius: 999px;
      margin: 7px 0 6px;
      overflow: visible;
    }
    .mobile-ladder-fill {
      height: 100%;
      border-radius: 999px;
    }
    .mobile-ladder-coin {
      position: absolute;
      left: 50%;
      top: -3px;
      bottom: -3px;
      width: 2px;
      border-left: 2px dashed var(--warn);
    }
    .mobile-ladder-meta {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 6px;
      font-size: 0.86rem;
      color: var(--muted);
    }
    @media (max-width: 680px) {
      .wrap { padding: 0 12px; }
      .nav-link { padding: 5px 8px; font-size: 0.82rem; }
      .lead, .banner, .card, .chart-box { overflow-wrap: anywhere; }
      h1 { font-size: 1.35rem; }
      th, td { padding: 8px 9px; font-size: 0.82rem; }
      .metric-val { font-size: 1.3rem; }
    }
    @media (max-width: 600px) {
      .hero-ladder-desktop { display: none; }
      .hero-ladder-mobile { display: block; }
    }
    /* Columns a phone can do without, so the number that matters stays on screen. */
    @media (max-width: 560px) {
      .hide-sm { display: none; }
    }
  </style>
</head>
<body>
  <a href="#main" class="skip-link">Skip to content</a>
  <header class="topbar">
    <div class="wrap topbar-inner">
      <a href="/" class="brand">
        <span>Weekend Tape</span>
        <span class="brand-tag">Solana x Wall Street</span>
      </a>
      <nav aria-label="Primary">
        ${navItem("/", "Weekends", "home")}
        ${navItem("/overnight", "Overnight", "overnight")}
        ${navItem("/events", "Events", "events")}
        ${navItem("/live", "Live Tape", "live")}
        ${navItem("/monday", "Monday Call", "monday")}
        ${navItem("/notes", "Monday Notes", "notes")}
        ${navItem("/methodology", "Methodology", "methodology")}
      </nav>
    </div>
  </header>
  <main id="main" class="wrap">
    ${options.bodyHtml}
  </main>
  <footer class="site-footer">
    <div class="wrap footer-inner">
      <span>Observational analytics only. Not financial advice. Data by CoinGecko API · US equities via Yahoo Finance · NYSE calendar.</span>
      <span><a href="/widget">Embed the live widget</a> · Solana tokenized stock gap telemetry</span>
    </div>
  </footer>
</body>
</html>`;
}
