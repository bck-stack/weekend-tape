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
  const pct = decimal * 100;
  const sign = signed && pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(digits)}%`;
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

export function renderPageShell(options: {
  title: string;
  activeNav: "home" | "live" | "notes" | "methodology";
  bodyHtml: string;
}): string {
  const navItem = (href: string, label: string, key: "home" | "live" | "notes" | "methodology") => {
    const active = options.activeNav === key;
    return `<a href="${href}" class="nav-link${active ? " active" : ""}"${active ? ' aria-current="page"' : ""}>${escHtml(label)}</a>`;
  };

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escHtml(options.title)} — Weekend Tape</title>
  <style>
    :root {
      --bg: #f6f4ef;
      --surface: #ffffff;
      --surface-alt: #efece4;
      --ink: #16181d;
      --muted: #5b616e;
      --border: #dad5c9;
      --accent: #0f5c4d;
      --accent-soft: #e4f1ed;
      --warn: #a15c00;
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
    .wrap { max-width: 1180px; margin: 0 auto; padding: 0 18px; }
    .topbar-inner {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 0;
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
    main { padding: 24px 0 48px; }
    h1 { font-size: 1.8rem; letter-spacing: -0.02em; margin: 0 0 8px; line-height: 1.2; }
    h2 { font-size: 1.25rem; margin: 28px 0 10px; letter-spacing: -0.01em; }
    h3 { font-size: 1.05rem; margin: 0 0 8px; }
    .lead { color: var(--muted); margin: 0 0 20px; max-width: 72ch; }
    .grid-cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 12px;
      margin: 18px 0 24px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 14px 16px;
    }
    .metric-label { font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); font-weight: 600; }
    .metric-val { font-size: 1.55rem; font-weight: 750; font-family: var(--mono); margin-top: 4px; }
    .metric-sub { font-size: 0.82rem; color: var(--muted); margin-top: 4px; }
    .banner {
      background: var(--surface);
      border: 1px solid var(--border);
      border-left: 4px solid var(--accent);
      border-radius: 8px;
      padding: 14px 16px;
      margin: 16px 0;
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
      margin-bottom: 22px;
    }
    table { width: 100%; border-collapse: collapse; font-size: 0.9rem; }
    th, td { padding: 10px 12px; text-align: left; border-bottom: 1px solid var(--border); }
    th {
      background: var(--surface-alt);
      font-size: 0.78rem;
      text-transform: uppercase;
      letter-spacing: 0.04em;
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
      margin-bottom: 24px;
    }
    .chart-caption {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 8px;
      font-size: 0.8rem;
      color: var(--muted);
      margin-top: 8px;
    }
    button.btn {
      background: var(--accent);
      color: #fff;
      border: none;
      border-radius: 6px;
      padding: 8px 14px;
      font-weight: 650;
      font-size: 0.88rem;
      cursor: pointer;
    }
    button.btn:disabled { opacity: 0.6; cursor: wait; }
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
    @media (max-width: 680px) {
      h1 { font-size: 1.45rem; }
      th, td { padding: 8px 9px; font-size: 0.82rem; }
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
        ${navItem("/", "Leaderboard", "home")}
        ${navItem("/live", "Live Tape", "live")}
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
      <span>Solana tokenized stock gap telemetry</span>
    </div>
  </footer>
  <script>
    async function triggerSync(btnId, statusId, full) {
      const btn = document.getElementById(btnId);
      const status = document.getElementById(statusId);
      if (!btn || !status) return;
      btn.disabled = true;
      status.textContent = "Syncing CoinGecko Pro + Yahoo Finance...";
      try {
        const res = await fetch(full ? "/api/sync?full=1" : "/api/sync", { method: "POST" });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || "Sync failed");
        status.textContent = "Synced " + json.run.tokensSynced + " tokens (" + json.run.gapsComputed + " gaps). Reloading...";
        window.location.reload();
      } catch (err) {
        status.textContent = "Sync error: " + (err && err.message ? err.message : String(err));
        btn.disabled = false;
      }
    }
  </script>
</body>
</html>`;
}
