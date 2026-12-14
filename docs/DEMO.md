# Weekend Tape — 3-Minute Demo Script

## Prerequisites

1. Run `npm install && npm run typecheck && npm test` (`24 test files, 156 tests`).
2. Configure `.dev.vars` with `COINGECKO_API_KEY`, `COINGECKO_API_MODE=pro`, and `ADMIN_TOKEN`.
3. Apply local D1 migrations: `npx wrangler d1 migrations apply weekend-tape-db --local`.
4. Start locally: `npx wrangler dev --port 8787 --test-scheduled`.

## Walkthrough (3 Minutes)

1. **0:00–0:45 — Protected Sync & "When Did Solana Know?" Hero (`/`)**
   - Demonstrate `POST /api/sync?full=1` rejects missing `x-admin-token` with `401 Unauthorized`, then run with `-H "x-admin-token: $ADMIN_TOKEN"`.
   - Open `/` and walk through the 4-bar ladder chart: before futures reopened Sun `18:00 ET`, Solana pointed the right way **<!--n:sun_rate-->61.4%<!--/n-->** (`<!--n:sun_hits-->261/425<!--/n-->`); by Mon `04:00 ET` before US pre-market it reached **<!--n:mon4_rate-->74.4%<!--/n-->** (`<!--n:mon4_hits-->317/426<!--/n-->`) and missed <!--n:less_miss-->30%<!--/n--> less than assuming no change, alongside Wilson 95% confidence intervals and the shared-weekend note (**<!--n:weekends-->76<!--/n--> distinct weekends, not <!--n:pairs-->426<!--/n--> independent tests**). Numbers as of <!--n:asof-->14 Dec 2026<!--/n-->; the site re-scores every Monday.
2. **0:45–1:30 — Checkpoint Leaderboard & Weekend Liquidity (`/stocks/TSLAx`)**
   - Switch checkpoint tabs on `/` (default **Mon 04:00 ET**) showing plain-language metrics (*Direction Right*, *Solana Average Miss*, *"No Change" Guess Miss*).
   - Click into `/stocks/TSLAx` to show all 4 checkpoints per weekend and **Weekend Liquidity** (`$1,000` and `$10,000` buy/sell price impacts computed from CoinGecko pool reserves).
3. **1:30–2:15 — Live Tape States (`/live`, `/methodology`)**
   - Open `/live` showing the outside-weekend state (*"Next weekend window opens Fri 16:00 ET … Below: last weekend, Fri 27 Nov – Mon 30 Nov."*), **Low Liquidity Warning** badges for shallow pools (**Thin weekend trading** for deep pools that have barely traded since Friday's close), and "No reliable pool price" for thin Ondo pools.
4. **2:15–3:00 — Automated Monday Note & 1200x630 PNG Card (`/notes`, `/notes/2026-11-27_to_2026-11-30`)**
   - Open `/notes/2026-11-27_to_2026-11-30` highlighting the weekend ladder summary, 3-post X thread draft, and embedded 1200x630 PNG share card served live at `/notes/2026-11-27_to_2026-11-30/card.png`.
