import { TOKEN_UNIVERSE } from "../universe/tokens.js";
import { escHtml, renderPageShell } from "./layout.js";

/**
 * /widget: how to put the live implied-open badge on another site, with a live preview
 * that follows the chosen token and theme, and copy-ready code for both ways of embedding.
 */
export function renderWidgetPage(input: { origin: string }): string {
  const origin = input.origin.replace(/\/$/, "");
  const first = TOKEN_UNIVERSE[0]?.symbol ?? "TSLAx";
  const options = TOKEN_UNIVERSE.map(
    (t) =>
      `<option value="${escHtml(t.symbol)}"${t.symbol === first ? " selected" : ""}>${escHtml(t.symbol)} · ${escHtml(t.underlying)} (${escHtml(t.issuer)})</option>`
  ).join("");

  const scriptCode = (sym: string, theme: string) =>
    `<div class="weekend-tape-widget" data-symbol="${sym}" data-theme="${theme}"></div>\n<script src="${origin}/widget.js" async></script>`;
  const iframeCode = (sym: string, theme: string) =>
    `<iframe src="${origin}/embed/${sym}?theme=${theme}" title="Weekend Tape ${sym}" width="460" height="84" style="border:0;max-width:100%"></iframe>`;

  const bodyHtml = `
<style>
  .wg-hero h1 { margin: 0 0 6px; font-size: clamp(1.6rem, 3.2vw, 2.2rem); letter-spacing: -0.02em; }
  .wg-hero p { margin: 0; color: var(--muted); max-width: 62ch; }
  .wg-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; margin-top: 16px; }
  .wg-controls { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; margin-bottom: 14px; }
  .wg-controls label { display: grid; gap: 4px; font-size: 0.8rem; color: var(--muted); font-weight: 600; }
  .wg-controls select { font: inherit; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--surface); color: inherit; min-width: 230px; }
  .wg-seg { display: inline-flex; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
  .wg-seg button { font: inherit; border: 0; padding: 8px 14px; background: var(--surface); color: inherit; cursor: pointer; }
  .wg-seg button[aria-pressed="true"] { background: var(--accent, #0f5c4d); color: #fff; }
  .wg-stage { border-radius: 12px; padding: 18px; display: grid; place-items: center; min-height: 120px; border: 1px dashed var(--border); }
  .wg-stage.dark { background: #0e1116; }
  .wg-stage.light { background: var(--surface-alt); }
  .wg-stage iframe { width: 100%; max-width: 460px; height: 84px; border: 0; }
  .wg-code h3 { margin: 0 0 4px; font-size: 1rem; }
  .wg-code p { margin: 0 0 8px; color: var(--muted); font-size: 0.86rem; }
  .wg-pre { position: relative; }
  .wg-pre pre { margin: 0; white-space: pre-wrap; word-break: break-all; font-size: 0.8rem; background: var(--surface-alt); padding: 12px 84px 12px 12px; border-radius: 10px; border: 1px solid var(--border); }
  .wg-copy { position: absolute; top: 8px; right: 8px; font: inherit; font-size: 0.8rem; font-weight: 600; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--border); background: var(--surface); color: inherit; cursor: pointer; }
  .wg-facts { margin: 14px 0 0; padding-left: 18px; color: var(--muted); font-size: 0.88rem; }
  .wg-facts li { margin: 3px 0; }
  @media (max-width: 820px) { .wg-grid { grid-template-columns: 1fr; } .wg-stage { padding: 8px; } .wg-controls select { min-width: 0; width: 100%; } .wg-controls label { width: 100%; } }
</style>
<section class="card wg-hero" style="margin-top:8px;">
  <h1>Put the live Monday gap on your site</h1>
  <p>A small badge that shows where Solana prices a stock while Wall Street is closed, and the open it implies. It updates on its own, works in Substack, Ghost, WordPress or any HTML page, and is free.</p>
</section>

<div class="wg-grid">
  <section class="card">
    <div class="wg-controls">
      <label>Token
        <select id="wg-symbol">${options}</select>
      </label>
      <div class="wg-seg" role="group" aria-label="Theme">
        <button type="button" data-theme="light" aria-pressed="true">Light</button>
        <button type="button" data-theme="dark" aria-pressed="false">Dark</button>
      </div>
    </div>
    <div id="wg-stage" class="wg-stage light">
      <iframe id="wg-preview" src="${escHtml(`${origin}/embed/${first}?theme=light`)}" title="Weekend Tape live preview"></iframe>
    </div>
    <ul class="wg-facts">
      <li>Live data: over the weekend, the latest Solana price and the implied Monday open against Friday's close; between weekends, the last scored call (Solana's 04:00 ET reading and how the stock really opened).</li>
      <li>Credits CoinGecko API inside the badge; no tracking, no cookies.</li>
      <li>See it on another domain: <a href="https://weekend-tape-embed-demo.vercel.app" rel="noopener">weekend-tape-embed-demo.vercel.app</a></li>
    </ul>
  </section>

  <section class="card wg-code">
    <h3>Script tag</h3>
    <p>Paste where the badge should appear. Several badges on one page share one script.</p>
    <div class="wg-pre"><pre id="wg-script">${escHtml(scriptCode(first, "light"))}</pre><button type="button" class="wg-copy" data-target="wg-script">Copy</button></div>
    <h3 style="margin-top:16px;">Plain iframe</h3>
    <p>For editors that do not allow scripts (Substack embeds, Notion, many CMS blocks).</p>
    <div class="wg-pre"><pre id="wg-iframe">${escHtml(iframeCode(first, "light"))}</pre><button type="button" class="wg-copy" data-target="wg-iframe">Copy</button></div>
  </section>
</div>

<script>
(function () {
  var origin = ${JSON.stringify(origin)};
  var sel = document.getElementById("wg-symbol");
  var stage = document.getElementById("wg-stage");
  var frame = document.getElementById("wg-preview");
  var theme = "light";
  function scriptCode(s, t) { return '<div class="weekend-tape-widget" data-symbol="' + s + '" data-theme="' + t + '"></div>\\n<script src="' + origin + '/widget.js" async><\\/script>'; }
  function iframeCode(s, t) { return '<iframe src="' + origin + '/embed/' + s + '?theme=' + t + '" title="Weekend Tape ' + s + '" width="460" height="84" style="border:0;max-width:100%"></iframe>'; }
  function update() {
    var s = sel.value;
    frame.src = origin + "/embed/" + encodeURIComponent(s) + "?theme=" + theme;
    stage.className = "wg-stage " + theme;
    document.getElementById("wg-script").textContent = scriptCode(s, theme);
    document.getElementById("wg-iframe").textContent = iframeCode(s, theme);
  }
  sel.addEventListener("change", update);
  document.querySelectorAll(".wg-seg button").forEach(function (b) {
    b.addEventListener("click", function () {
      theme = b.getAttribute("data-theme");
      document.querySelectorAll(".wg-seg button").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      update();
    });
  });
  document.querySelectorAll(".wg-copy").forEach(function (b) {
    b.addEventListener("click", function () {
      var text = document.getElementById(b.getAttribute("data-target")).textContent;
      navigator.clipboard.writeText(text).then(function () {
        b.textContent = "Copied";
        setTimeout(function () { b.textContent = "Copy"; }, 1500);
      });
    });
  });
})();
</script>`;

  return renderPageShell({
    title: "Embed the live Monday gap · Weekend Tape",
    activeNav: "widget",
    bodyHtml,
    ogDescription: "A free live badge for newsletters and blogs: where Solana prices a US stock while Wall Street is closed.",
  });
}
