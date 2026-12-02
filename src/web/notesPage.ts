import type { MondayNoteMetrics } from "../notes/mondayNote.js";
import type { StoredMondayNote } from "../storage/tapeStore.js";
import { escHtml, fmtPct, fmtUsd, renderPageShell } from "./layout.js";

function renderMarkdownParagraphs(markdown: string): string {
  return markdown
    .split(/\n{2,}/)
    .map((block) => {
      const trimmed = block.trim();
      if (trimmed.startsWith("### ")) {
        return `<h3>${escHtml(trimmed.slice(4))}</h3>`;
      }
      if (trimmed.startsWith("- ")) {
        const items = trimmed
          .split("\n")
          .filter((l) => l.startsWith("- "))
          .map((l) => {
            const safe = escHtml(l.slice(2)).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
            return `<li>${safe}</li>`;
          })
          .join("");
        return `<ul>${items}</ul>`;
      }
      const safe = escHtml(trimmed).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
      return `<p>${safe}</p>`;
    })
    .join("");
}

export function renderNotesArchivePage(input: {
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
              Hit Rate: <strong>${fmtPct(m.hitRate, 1, false)}</strong> (${m.hits}/${m.tokenCount}) · Model MAE: <strong>${fmtPct(m.modelMaePct, 2, false)}</strong> vs 0% Baseline: ${fmtPct(m.zeroBaselineMaePct, 2, false)} · ${beat ? '<span class="pos">Beat baseline</span>' : '<span class="neg">Trailed baseline</span>'}
            </div>
          </div>
          <div style="display:flex;gap:8px;align-items:center;">
            <a href="/notes/${encodeURIComponent(n.windowId)}/card.svg" class="nav-link" target="_blank" rel="noopener">Share Card SVG</a>
            <a href="/notes/${encodeURIComponent(n.windowId)}" class="btn">Read Note</a>
          </div>
        </div>
      </div>`;
    })
    .join("");

  const existingIds = new Set(input.notes.map((n) => n.windowId));
  const pendingWindows = input.availableWindowIds.filter((id) => !existingIds.has(id)).slice(0, 8);

  const pendingHtml =
    pendingWindows.length > 0
      ? `<div class="card" style="margin-top:20px;">
          <h3>Generate Notes for Historical Weekends</h3>
          <p class="metric-sub">Any completed weekend in D1 can be rendered into a grounded Monday Note and 1200x630 share card.</p>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;">
            ${pendingWindows
              .map(
                (id) =>
                  `<button type="button" class="btn" onclick="generateNote('${escHtml(id)}')">Generate ${escHtml(id)}</button>`
              )
              .join("")}
          </div>
          <div id="note-gen-status" class="metric-sub" style="margin-top:10px;"></div>
        </div>`
      : "";

  const bodyHtml = `
    <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;">
      <div>
        <h1>Monday Morning Notes Archive</h1>
        <p class="lead">Automated post-open debriefs summarizing Solana weekend accuracy, zero-gap baseline edge, and X-thread drafts.</p>
      </div>
      <button type="button" class="btn" onclick="generateNote('')">Generate Latest Monday Note</button>
    </div>
    <div id="note-gen-top-status" class="metric-sub" style="margin-bottom:14px;"></div>

    ${noteCards || '<div class="banner banner-warn"><div>No Monday Notes generated yet. Click <strong>Generate Latest Monday Note</strong> after running backfill.</div></div>'}
    ${pendingHtml}

    <script>
      async function generateNote(windowId) {
        const st = document.getElementById("note-gen-status") || document.getElementById("note-gen-top-status");
        if (st) st.textContent = "Generating grounded Monday Note...";
        try {
          const url = windowId ? "/api/notes/generate?window=" + encodeURIComponent(windowId) : "/api/notes/generate";
          const res = await fetch(url, { method: "POST" });
          const json = await res.json();
          if (!res.ok || !json.ok) throw new Error(json.error || "Generation failed");
          window.location.href = "/notes/" + encodeURIComponent(json.note.windowId);
        } catch (err) {
          if (st) st.textContent = "Error: " + (err && err.message ? err.message : String(err));
        }
      }
    </script>
  `;

  return renderPageShell({
    title: "Monday Notes",
    activeNav: "notes",
    bodyHtml,
  });
}

export function renderSingleNotePage(note: StoredMondayNote): string {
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
        <td>${t.directionHit ? '<span class="pill pill-good">HIT</span>' : '<span class="pill pill-bad">MISS</span>'}</td>
      </tr>`
    )
    .join("");

  const bodyHtml = `
    <div style="margin-bottom:10px;"><a href="/notes">&lt;- All Monday Notes</a></div>
    <h1>${escHtml(note.title)}</h1>
    <p class="lead">
      Generated: <span class="mono">${escHtml(note.createdAt.slice(0, 19))}Z</span> · Mode: <strong>${note.llmGrounded ? "OpenRouter Verified" : "Deterministic Grounded"}</strong> · Duration: ${m.durationHours}h
    </p>

    <div class="grid-cards">
      <div class="card">
        <div class="metric-label">Direction Hit Rate</div>
        <div class="metric-val">${fmtPct(m.hitRate, 1, false)}</div>
        <div class="metric-sub">${m.hits} of ${m.tokenCount} tokens</div>
      </div>
      <div class="card">
        <div class="metric-label">Model MAE</div>
        <div class="metric-val">${fmtPct(m.modelMaePct, 2, false)}</div>
        <div class="metric-sub">vs 0% baseline: ${fmtPct(m.zeroBaselineMaePct, 2, false)}</div>
      </div>
      <div class="card">
        <div class="metric-label">Closest Call</div>
        <div class="metric-val">${escHtml(m.closestCall.symbol)}</div>
        <div class="metric-sub">Abs error ${fmtPct(m.closestCall.absErrorPct, 2, false)}</div>
      </div>
      <div class="card">
        <div class="metric-label">Total Wkd Volume</div>
        <div class="metric-val">${fmtUsd(m.totalWeekendVolumeUsd, true)}</div>
        <div class="metric-sub">Data by CoinGecko API</div>
      </div>
    </div>

    <div class="card" style="margin-bottom:22px;">
      ${renderMarkdownParagraphs(note.markdownBody)}
    </div>

    <h2>Branded Share Card (1200x630 SVG)</h2>
    <div class="chart-box">
      <img src="/notes/${encodeURIComponent(note.windowId)}/card.svg" alt="${escHtml(note.title)} share card" style="width:100%;height:auto;border-radius:8px;border:1px solid var(--border);display:block;" />
      <div class="chart-caption">
        <a href="/notes/${encodeURIComponent(note.windowId)}/card.svg" download="weekend-tape-${escHtml(note.windowId)}.svg">Download 1200x630 Share Card SVG</a>
        <span>Data by CoinGecko API</span>
      </div>
    </div>

    <h2>X / Twitter Thread Draft</h2>
    ${threadHtml}

    <h2>Per-Token Breakdown</h2>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Token</th>
            <th class="num">Implied Gap</th>
            <th class="num">Actual Gap</th>
            <th class="num">Abs Error</th>
            <th class="num">Weekend Vol</th>
            <th>Result</th>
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
  });
}
