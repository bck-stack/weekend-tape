import type { MondayNoteMetrics } from "../notes/mondayNote.js";
import type { StoredMondayNote } from "../storage/tapeStore.js";
import { escHtml, fmtPct, fmtUsd, formatHumanUtc, renderPageShell } from "./layout.js";

function renderMarkdownParagraphs(markdown: string): string {
  const inlineBold = (s: string) => escHtml(s).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  return markdown
    .split(/\n{2,}/)
    .map((block) => {
      const lines = block.trim().split("\n");
      if (lines[0].startsWith("### ")) {
        const heading = `<h3 style="margin-top:14px;">${escHtml(lines[0].slice(4))}</h3>`;
        const rest = lines.slice(1).filter((l) => l.startsWith("- "));
        if (rest.length > 0) {
          return `${heading}<ul style="margin:6px 0 0;padding-left:20px;">${rest
            .map((l) => `<li>${inlineBold(l.slice(2))}</li>`)
            .join("")}</ul>`;
        }
        return heading;
      }
      if (lines.every((l) => l.startsWith("- "))) {
        return `<ul style="margin:6px 0 0;padding-left:20px;">${lines
          .map((l) => `<li>${inlineBold(l.slice(2))}</li>`)
          .join("")}</ul>`;
      }
      return `<p>${inlineBold(block.trim())}</p>`;
    })
    .join("");
}

export function renderNotesArchivePage(input: {
  origin?: string;
  notes: StoredMondayNote[];
  availableWindowIds: string[];
}): string {
  const noteCards = input.notes
    .map((n) => {
      const m = JSON.parse(n.metricsJson) as MondayNoteMetrics;
      const beat = m.modelMaePct < m.zeroBaselineMaePct;
      return `<div class="card" style="margin-bottom:14px;">
        <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:10px;">
          <div>
            <a href="/notes/${encodeURIComponent(n.windowId)}" style="font-size:1.1rem;font-weight:750;">${escHtml(n.title)}</a>
            <div class="metric-sub">
              Mon 04:00 ET Direction Right: <strong>${fmtPct(m.hitRate, 1, false)}</strong> (${m.hits}/${m.tokenCount}) · Avg Miss: <strong>${fmtPct(m.modelMaePct, 2, false)}</strong> vs "No Change" Guess: ${fmtPct(m.zeroBaselineMaePct, 2, false)} · ${beat ? '<span class="pos">Beat "no change"</span>' : '<span class="neg">Trailed "no change"</span>'}
            </div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <a href="/notes/${encodeURIComponent(n.windowId)}/card.png" class="nav-link" target="_blank" rel="noopener">Share Card PNG</a>
            <a href="/notes/${encodeURIComponent(n.windowId)}" class="btn">Read Note</a>
          </div>
        </div>
      </div>`;
    })
    .join("");

  const emptyNoteHtml =
    input.availableWindowIds.length > 0
      ? `<div class="banner banner-warn"><div>No Monday Notes published yet (${input.availableWindowIds.length} weekend window(s) awaiting scheduled Monday post-open note job).</div></div>`
      : `<div class="banner banner-warn"><div>No Monday Notes published yet. Notes generate automatically after each Monday open cron sync.</div></div>`;

  const bodyHtml = `
    <div>
      <h1>Monday Morning Notes Archive</h1>
      <p class="lead">Automated post-open debriefs leading with when Solana priced Monday's move across all four weekend checkpoints, plus PNG share cards for X.</p>
    </div>

    ${noteCards || emptyNoteHtml}
  `;

  return renderPageShell({
    title: "Monday Notes",
    activeNav: "notes",
    bodyHtml,
    ogImageUrl:
      input.notes.length > 0
        ? `/notes/${encodeURIComponent(input.notes[0].windowId)}/card.png`
        : null,
    origin: input.origin,
  });
}

export function renderSingleNotePage(note: StoredMondayNote, origin?: string): string {
  const m = JSON.parse(note.metricsJson) as MondayNoteMetrics;
  const threadHtml = note.xThread
    .map(
      (post, idx) => `<div class="card" style="margin-bottom:10px;">
        <div class="metric-label">X Post ${idx + 1}/${note.xThread.length}</div>
        <pre style="white-space:pre-wrap;font-family:var(--sans);margin:6px 0 0;font-size:0.92rem;">${escHtml(post)}</pre>
      </div>`
    )
    .join("");

  const moverRows = m.topMovers
    .map(
      (t) => `<tr>
        <td><a href="/stocks/${encodeURIComponent(t.symbol)}" class="mono" style="font-weight:700;">${escHtml(t.symbol)}</a> <span class="metric-sub">${escHtml(t.underlying)}</span></td>
        <td class="num ${t.impliedGapPct >= 0 ? "pos" : "neg"}">${fmtPct(t.impliedGapPct)}</td>
        <td class="num ${t.actualGapPct >= 0 ? "pos" : "neg"}">${fmtPct(t.actualGapPct)}</td>
        <td class="num">${fmtPct(t.absErrorPct, 2, false)}</td>
        <td class="num">${fmtUsd(t.weekendVolumeUsd, true)}</td>
        <td>${t.directionHit ? '<span class="pill pill-good">RIGHT</span>' : '<span class="pill pill-bad">MISS</span>'}</td>
      </tr>`
    )
    .join("");

  const pngUrl = `/notes/${encodeURIComponent(note.windowId)}/card.png`;
  const svgUrl = `/notes/${encodeURIComponent(note.windowId)}/card.svg`;

  const bodyHtml = `
    <div style="margin-bottom:10px;"><a href="/notes">&larr; All Monday Notes</a></div>
    <h1>${escHtml(note.title)}</h1>
    <p class="lead">
      Published ${escHtml(formatHumanUtc(note.createdAt))} · Deterministic Data Report · Window Duration: ${m.durationHours}h
    </p>

    <div class="grid-cards">
      <div class="card">
        <div class="metric-label">Mon 04:00 ET Direction Right</div>
        <div class="metric-val">${fmtPct(m.hitRate, 1, false)}</div>
        <div class="metric-sub">${m.hits} of ${m.tokenCount} tokens</div>
      </div>
      <div class="card">
        <div class="metric-label">Solana Average Miss</div>
        <div class="metric-val">${fmtPct(m.modelMaePct, 2, false)}</div>
        <div class="metric-sub">"No change" guess: ${fmtPct(m.zeroBaselineMaePct, 2, false)}</div>
      </div>
      <div class="card">
        <div class="metric-label">Closest Read</div>
        <div class="metric-val">${escHtml(m.closestCall.symbol)}</div>
        <div class="metric-sub">Miss ${fmtPct(m.closestCall.absErrorPct, 2, false)}</div>
      </div>
      <div class="card">
        <div class="metric-label">Total Weekend Volume</div>
        <div class="metric-val">${fmtUsd(m.totalWeekendVolumeUsd, true)}</div>
        <div class="metric-sub">Data by CoinGecko API</div>
      </div>
    </div>

    <div class="card" style="margin-bottom:22px;">
      ${renderMarkdownParagraphs(note.markdownBody)}
    </div>

    <h2>Branded Share Card (1200x630 PNG for X)</h2>
    <div class="chart-box">
      <img src="${escHtml(pngUrl)}" alt="${escHtml(note.title)} share card" width="1200" height="630" style="width:100%;height:auto;border-radius:8px;border:1px solid var(--border);display:block;" />
      <div class="chart-caption">
        <span><a href="${escHtml(pngUrl)}" download="weekend-tape-${escHtml(note.windowId)}.png">Download 1200x630 PNG</a> · <a href="${escHtml(svgUrl)}" target="_blank" rel="noopener">View Source SVG</a></span>
        <span>Data by CoinGecko API</span>
      </div>
    </div>

    <h2>X / Twitter Thread Draft (ready to post)</h2>
    <p class="lead" style="font-size:0.9rem;margin-top:-6px;">Ready every Monday morning tagging <code>@coingecko_api</code> and <code>@superteam</code> alongside the 1200x630 PNG card above.</p>
    ${threadHtml}

    <h2>Per-Token Breakdown (Mon 04:00 ET Read)</h2>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Token</th>
            <th class="num">Solana Read</th>
            <th class="num">Wall St Open</th>
            <th class="num">Average Miss</th>
            <th class="num">Weekend Vol</th>
            <th>Direction</th>
          </tr>
        </thead>
        <tbody>
          ${moverRows}
        </tbody>
      </table>
    </div>
  `;

  return renderPageShell({
    title: note.title,
    activeNav: "notes",
    bodyHtml,
    ogImageUrl: pngUrl,
    origin,
  });
}
