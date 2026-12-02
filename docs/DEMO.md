# Weekend Tape — 3-Minute Demo Script

## Prerequisites

1. Run `npm install && npm run typecheck && npm test` (expects 7 test files, 21 tests passing).
2. Configure `.dev.vars` (or Worker secrets) with `COINGECKO_API_KEY` and `COINGECKO_API_MODE=pro`.
3. Apply local D1 migrations: `npx wrangler d1 migrations apply weekend-tape-db --local`.
4. Start locally: `npx wrangler dev --port 8787 --test-scheduled`.

## Walkthrough (3 Minutes)

1. **0:00–0:45 — Backfill & Empirical Headline (`/`)**
   - Trigger `POST /api/sync?full=1` (or click **Run Initial Backfill** in the UI) to populate all 11 Solana pools across up to 18 weekends of real data.
   - Highlight aggregate Leaderboard metrics: liquid **xStocks Raydium CLMM** pools achieve **72%–100% direction hit rates** and roughly cut prediction MAE in half compared to the naive **0% gap baseline** (e.g., `TSLAx` 0.63% MAE vs 1.48% zero baseline over 18 weekends; `NVDAx` 1.05% MAE vs 3.34%).
2. **0:45–1:30 — Why Liquidity Matters: Cross-Issuer Comparison (`/stocks/TSLAx` & `/stocks/NVDAon`)**
   - Scroll to **Cross-Issuer Liquidity Comparison** (`xStocks` on Raydium CLMM `$2.21M–$2.54M` vs `Ondo` on Manifest CLOB).
   - Point out that `NVDAon` (`n = 2`, flagged `Low n (<4)`) has `10.70%` MAE vs `4.81%` zero-gap baseline — demonstrating empirically that weekend price discovery fails without AMM depth.
   - Click into `/stocks/TSLAx` to inspect the dual-bar implied vs actual gap SVG chart, weekend volume strip, and `2026-11-27` Black Friday `13:00 ET` early-close badge (where TSLAx implied `+3.83%` and TSLA opened `+3.75%`).
3. **1:30–2:15 — Live Weekend Tape & Lookahead Safeguards (`/live`, `/methodology`)**
   - Open `/live` to show real-time Solana price vs last US close, Friday basis subtraction, 48h hourly sparklines, and explicit **Low Liquidity Warning** badges below `$200K` pool depth or `$10K` weekend volume.
   - Open `/methodology` to summarize zero-lookahead hourly bar alignment (`ts + 3600 <= 09:30 ET`).
4. **2:15–3:00 — Automated Monday Note & Share Card (`/notes`, `/notes/2026-11-27_to_2026-11-30`)**
   - Visit `/notes`, generate or open `2026-11-27_to_2026-11-30`, show the grounded Monday debrief, ready-to-post 3-tweet thread draft, and embedded 1200x630 `/card.svg` social image.
