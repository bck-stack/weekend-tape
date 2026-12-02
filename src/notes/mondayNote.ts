import type { WeekendGapObservation } from "../metrics/engine.js";
import type { StoredMondayNote, TapeStore } from "../storage/tapeStore.js";
import { escHtml, fmtPct, fmtUsd } from "../web/layout.js";

export interface MondayNoteMetrics {
  windowId: string;
  closeDateEt: string;
  openDateEt: string;
  durationHours: number;
  isEarlyClose: boolean;
  isExtendedHoliday: boolean;
  tokenCount: number;
  hits: number;
  hitRate: number;
  modelMaePct: number;
  zeroBaselineMaePct: number;
  totalWeekendVolumeUsd: number;
  closestCall: { symbol: string; impliedGapPct: number; actualGapPct: number; absErrorPct: number };
  biggestMiss: { symbol: string; impliedGapPct: number; actualGapPct: number; absErrorPct: number };
  topMovers: Array<{
    symbol: string;
    underlying: string;
    impliedGapPct: number;
    actualGapPct: number;
    absErrorPct: number;
    directionHit: boolean;
    weekendVolumeUsd: number;
  }>;
}

export interface GenerateNoteOptions {
  store: TapeStore;
  windowId?: string;
  openRouterApiKey?: string;
  openRouterModel?: string;
  fetchFn?: typeof fetch;
}

export function buildMondayNoteMetrics(
  windowId: string,
  rows: WeekendGapObservation[]
): MondayNoteMetrics {
  const valid = rows.filter(
    (r) => r.windowId === windowId && r.dataStatus === "complete" && r.issuer === "xStocks"
  );
  const candidates =
    valid.length > 0
      ? valid
      : rows.filter((r) => r.windowId === windowId && r.dataStatus === "complete");

  if (candidates.length === 0) {
    throw new Error(`No completed token observations available for window ${windowId}`);
  }

  const hits = candidates.filter((r) => r.directionHit).length;
  const hitRate = hits / candidates.length;
  const modelMaePct = candidates.reduce((a, r) => a + r.absErrorPct, 0) / candidates.length;
  const zeroBaselineMaePct =
    candidates.reduce((a, r) => a + r.zeroBaselineAbsErrorPct, 0) / candidates.length;
  const totalWeekendVolumeUsd = candidates.reduce((a, r) => a + r.weekendVolumeUsd, 0);

  const byErr = [...candidates].sort((a, b) => a.absErrorPct - b.absErrorPct);
  const closest = byErr[0];
  const biggestMiss = byErr[byErr.length - 1];
  const byMove = [...candidates].sort(
    (a, b) => Math.abs(b.actualGapPct) - Math.abs(a.actualGapPct)
  );

  return {
    windowId,
    closeDateEt: candidates[0].closeDateEt,
    openDateEt: candidates[0].openDateEt,
    durationHours: candidates[0].durationHours,
    isEarlyClose: candidates[0].isEarlyClose,
    isExtendedHoliday: candidates[0].isExtendedHoliday,
    tokenCount: candidates.length,
    hits,
    hitRate,
    modelMaePct,
    zeroBaselineMaePct,
    totalWeekendVolumeUsd,
    closestCall: {
      symbol: closest.symbol,
      impliedGapPct: closest.impliedGapPct,
      actualGapPct: closest.actualGapPct,
      absErrorPct: closest.absErrorPct,
    },
    biggestMiss: {
      symbol: biggestMiss.symbol,
      impliedGapPct: biggestMiss.impliedGapPct,
      actualGapPct: biggestMiss.actualGapPct,
      absErrorPct: biggestMiss.absErrorPct,
    },
    topMovers: byMove.map((r) => ({
      symbol: r.symbol,
      underlying: r.underlying,
      impliedGapPct: r.impliedGapPct,
      actualGapPct: r.actualGapPct,
      absErrorPct: r.absErrorPct,
      directionHit: r.directionHit,
      weekendVolumeUsd: r.weekendVolumeUsd,
    })),
  };
}

function buildDeterministicNoteBody(m: MondayNoteMetrics): {
  title: string;
  markdownBody: string;
  xThread: string[];
} {
  const title = `Weekend Tape Note — ${m.closeDateEt} -> ${m.openDateEt} Monday Open`;
  const beatStr =
    m.modelMaePct < m.zeroBaselineMaePct
      ? `beat the 0% baseline by ${fmtPct(m.zeroBaselineMaePct - m.modelMaePct, 2, false)}`
      : `trailed the 0% baseline by ${fmtPct(m.modelMaePct - m.zeroBaselineMaePct, 2, false)}`;

  const leadLines = m.topMovers
    .slice(0, 4)
    .map(
      (t) =>
        `- **${t.symbol} (${t.underlying})**: Implied ${fmtPct(t.impliedGapPct)} vs Actual ${fmtPct(
          t.actualGapPct
        )} (${t.directionHit ? "HIT" : "MISS"}, err ${fmtPct(t.absErrorPct, 2, false)}, wkd vol ${fmtUsd(
          t.weekendVolumeUsd,
          true
        )})`
    )
    .join("\n");

  const markdownBody = [
    `Across **${m.tokenCount} primary Solana tokenized stocks** during the ${m.durationHours}h market closure (${m.closeDateEt} close to ${m.openDateEt} 09:30 ET open), pre-open 4h Solana VWAP predicted Monday open direction on **${m.hits}/${m.tokenCount} names (${fmtPct(m.hitRate, 1, false)})**.`,
    `Aggregate gap MAE came in at **${fmtPct(m.modelMaePct, 2, false)}** versus **${fmtPct(m.zeroBaselineMaePct, 2, false)}** for a naive 0% gap baseline (${beatStr}), backed by **${fmtUsd(m.totalWeekendVolumeUsd, true)}** in weekend DEX turnover.`,
    `**Closest call:** ${m.closestCall.symbol} implied ${fmtPct(m.closestCall.impliedGapPct)} vs actual ${fmtPct(m.closestCall.actualGapPct)} (${fmtPct(m.closestCall.absErrorPct, 2, false)} error). **Largest miss:** ${m.biggestMiss.symbol} implied ${fmtPct(m.biggestMiss.impliedGapPct)} vs actual ${fmtPct(m.biggestMiss.actualGapPct)}.`,
    `### Weekend Tape Scorecard\n${leadLines}`,
  ].join("\n\n");

  const post1 = `1/3 Solana Weekend Tape (${m.closeDateEt} -> ${m.openDateEt}): ${m.hits}/${m.tokenCount} (${fmtPct(m.hitRate, 1, false)}) direction hit rate across xStocks pools on ${fmtUsd(m.totalWeekendVolumeUsd, true)} weekend vol. MAE: ${fmtPct(m.modelMaePct, 2, false)} vs ${fmtPct(m.zeroBaselineMaePct, 2, false)} 0%-gap baseline. Data by CoinGecko API.`;
  const post2 = `2/3 Biggest moves & signal checks:\n${m.topMovers
    .slice(0, 3)
    .map(
      (t) =>
        `${t.symbol}: imp ${fmtPct(t.impliedGapPct)} -> act ${fmtPct(t.actualGapPct)} (${t.directionHit ? "HIT" : "MISS"})`
    )
    .join("\n")}`;
  const post3 = `3/3 Tightest call: ${m.closestCall.symbol} (${fmtPct(m.closestCall.absErrorPct, 2, false)} error). Largest miss: ${m.biggestMiss.symbol} (${fmtPct(m.biggestMiss.absErrorPct, 2, false)} error). Zero lookahead, Friday-basis adjusted.`;

  return { title, markdownBody, xThread: [post1, post2, post3] };
}

export function verifyNumericGrounding(text: string, metrics: MondayNoteMetrics): boolean {
  // Check that every percentage signed or numeric token mentioned in LLM text exists in metrics rounded forms
  const allowedPctValues = new Set<string>();
  const addPct = (d: number) => {
    const p1 = (d * 100).toFixed(1);
    const p2 = (d * 100).toFixed(2);
    allowedPctValues.add(p1);
    allowedPctValues.add(p2);
    allowedPctValues.add(Math.abs(Number(p1)).toFixed(1));
    allowedPctValues.add(Math.abs(Number(p2)).toFixed(2));
  };
  addPct(metrics.hitRate);
  addPct(metrics.modelMaePct);
  addPct(metrics.zeroBaselineMaePct);
  addPct(Math.abs(metrics.zeroBaselineMaePct - metrics.modelMaePct));
  for (const t of metrics.topMovers) {
    addPct(t.impliedGapPct);
    addPct(t.actualGapPct);
    addPct(t.absErrorPct);
  }

  const pctMatches = text.match(/[+-]?\d+\.\d+%/g) ?? [];
  for (const raw of pctMatches) {
    const numStr = raw.replace(/[+%]/g, "");
    const absStr = numStr.replace(/^-/, "");
    if (!allowedPctValues.has(numStr) && !allowedPctValues.has(absStr)) {
      return false;
    }
  }
  return true;
}

async function tryPolishWithOpenRouter(
  m: MondayNoteMetrics,
  apiKey: string,
  model: string,
  fetchFn: typeof fetch
): Promise<string | null> {
  try {
    const prompt = `Write a concise, objective 2-paragraph Monday morning market structure note summarizing these exact metrics (use ONLY the exact numbers provided, do not invent any percentages):\n${JSON.stringify(
      {
        window: `${m.closeDateEt} -> ${m.openDateEt}`,
        hits: `${m.hits}/${m.tokenCount}`,
        hitRatePct: (m.hitRate * 100).toFixed(1) + "%",
        modelMaePct: (m.modelMaePct * 100).toFixed(2) + "%",
        zeroBaselineMaePct: (m.zeroBaselineMaePct * 100).toFixed(2) + "%",
        topMovers: m.topMovers.slice(0, 4).map((t) => ({
          symbol: t.symbol,
          implied: fmtPct(t.impliedGapPct),
          actual: fmtPct(t.actualGapPct),
          err: fmtPct(t.absErrorPct, 2, false),
          hit: t.directionHit,
        })),
      }
    )}`;

    const res = await fetchFn("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 320,
        messages: [
          { role: "system", content: "You are a quantitative equity/crypto structure analyst. Never fabricate numbers." },
          { role: "user", content: prompt },
        ],
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.message?.content?.trim();
    if (!content) return null;
    return verifyNumericGrounding(content, m) ? content : null;
  } catch {
    return null;
  }
}

export async function generateAndStoreMondayNote(
  opts: GenerateNoteOptions
): Promise<StoredMondayNote> {
  const allGaps = await opts.store.listWeekendGaps({ status: "complete" });
  if (allGaps.length === 0) {
    throw new Error("Cannot generate Monday note: no completed weekend gaps stored.");
  }

  let windowId = opts.windowId;
  if (!windowId) {
    // Pick most recent window that has xStocks coverage
    const preferred = allGaps.find((g) => g.issuer === "xStocks") ?? allGaps[0];
    windowId = preferred.windowId;
  }

  const metrics = buildMondayNoteMetrics(windowId, allGaps);
  const det = buildDeterministicNoteBody(metrics);

  let markdownBody = det.markdownBody;
  let llmGrounded = false;
  if (opts.openRouterApiKey) {
    const fetchFn = opts.fetchFn ?? ((input, init) => fetch(input, init));
    const polished = await tryPolishWithOpenRouter(
      metrics,
      opts.openRouterApiKey,
      opts.openRouterModel || "google/gemini-2.5-flash-lite",
      fetchFn
    );
    if (polished) {
      markdownBody = `${polished}\n\n${det.markdownBody}`;
      llmGrounded = true;
    }
  }

  const note: StoredMondayNote = {
    windowId: metrics.windowId,
    closeDateEt: metrics.closeDateEt,
    openDateEt: metrics.openDateEt,
    title: det.title,
    markdownBody,
    xThread: det.xThread,
    metricsJson: JSON.stringify(metrics),
    llmGrounded,
    createdAt: new Date().toISOString(),
  };
  await opts.store.upsertMondayNote(note);
  return note;
}

export function renderMondayShareCardSvg(note: StoredMondayNote): string {
  const m = JSON.parse(note.metricsJson) as MondayNoteMetrics;
  const rows = m.topMovers.slice(0, 4);
  const rowSvg = rows
    .map((t, i) => {
      const y = 300 + i * 64;
      const badgeColor = t.directionHit ? "#126b3d" : "#a62626";
      const badgeText = t.directionHit ? "HIT" : "MISS";
      return `
        <rect x="64" y="${y}" width="1072" height="52" rx="8" fill="#ffffff" stroke="#dad5c9" />
        <text x="86" y="${y + 32}" font-family="ui-monospace, monospace" font-size="22" font-weight="700" fill="#16181d">${escHtml(t.symbol)}</text>
        <text x="230" y="${y + 32}" font-family="system-ui, sans-serif" font-size="18" fill="#5b616e">${escHtml(t.underlying)}</text>
        <text x="410" y="${y + 32}" font-family="ui-monospace, monospace" font-size="20" fill="#0f5c4d">Imp: ${escHtml(fmtPct(t.impliedGapPct))}</text>
        <text x="640" y="${y + 32}" font-family="ui-monospace, monospace" font-size="20" fill="#16181d">Act: ${escHtml(fmtPct(t.actualGapPct))}</text>
        <text x="860" y="${y + 32}" font-family="ui-monospace, monospace" font-size="18" fill="#5b616e">Err: ${escHtml(fmtPct(t.absErrorPct, 2, false))}</text>
        <rect x="1032" y="${y + 12}" width="84" height="28" rx="14" fill="${badgeColor}" />
        <text x="1074" y="${y + 31}" text-anchor="middle" font-family="ui-monospace, monospace" font-size="15" font-weight="700" fill="#ffffff">${badgeText}</text>
      `;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
    <rect width="1200" height="630" fill="#f6f4ef" />
    <rect x="36" y="32" width="1128" height="566" rx="18" fill="#f6f4ef" stroke="#16181d" stroke-width="2" />
    <text x="64" y="88" font-family="system-ui, sans-serif" font-size="18" font-weight="700" fill="#0f5c4d">WEEKEND TAPE · SOLANA X WALL STREET</text>
    <text x="1136" y="88" text-anchor="end" font-family="ui-monospace, monospace" font-size="18" fill="#5b616e">${escHtml(m.closeDateEt)} -&gt; ${escHtml(m.openDateEt)}</text>
    <text x="64" y="136" font-family="system-ui, sans-serif" font-size="34" font-weight="800" fill="#16181d">Monday Open Gap Scorecard</text>

    <rect x="64" y="164" width="252" height="104" rx="10" fill="#ffffff" stroke="#dad5c9" />
    <text x="84" y="194" font-family="system-ui, sans-serif" font-size="14" font-weight="700" fill="#5b616e">DIRECTION HIT RATE</text>
    <text x="84" y="242" font-family="ui-monospace, monospace" font-size="34" font-weight="800" fill="#126b3d">${escHtml(fmtPct(m.hitRate, 1, false))}</text>

    <rect x="336" y="164" width="252" height="104" rx="10" fill="#ffffff" stroke="#dad5c9" />
    <text x="356" y="194" font-family="system-ui, sans-serif" font-size="14" font-weight="700" fill="#5b616e">SOLANA TAPE MAE</text>
    <text x="356" y="242" font-family="ui-monospace, monospace" font-size="34" font-weight="800" fill="#0f5c4d">${escHtml(fmtPct(m.modelMaePct, 2, false))}</text>

    <rect x="608" y="164" width="252" height="104" rx="10" fill="#ffffff" stroke="#dad5c9" />
    <text x="628" y="194" font-family="system-ui, sans-serif" font-size="14" font-weight="700" fill="#5b616e">0%-GAP BASELINE MAE</text>
    <text x="628" y="242" font-family="ui-monospace, monospace" font-size="34" font-weight="800" fill="#5b616e">${escHtml(fmtPct(m.zeroBaselineMaePct, 2, false))}</text>

    <rect x="880" y="164" width="256" height="104" rx="10" fill="#ffffff" stroke="#dad5c9" />
    <text x="900" y="194" font-family="system-ui, sans-serif" font-size="14" font-weight="700" fill="#5b616e">WEEKEND VOLUME</text>
    <text x="900" y="242" font-family="ui-monospace, monospace" font-size="34" font-weight="800" fill="#16181d">${escHtml(fmtUsd(m.totalWeekendVolumeUsd, true))}</text>

    ${rowSvg}
    <text x="64" y="582" font-family="system-ui, sans-serif" font-size="15" fill="#5b616e">4h pre-open VWAP adjusted for Friday basis · Zero lookahead</text>
    <text x="1136" y="582" text-anchor="end" font-family="system-ui, sans-serif" font-size="15" font-weight="600" fill="#5b616e">Data by CoinGecko API</text>
  </svg>`;
}
