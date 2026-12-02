# Weekend Tape — Solana's Tokenized Stocks vs. Wall Street's Open

**Solana's tokenized stocks price Wall Street's news the moment it exists.** **Weekend Tape** is a Cloudflare Workers + D1 analytics engine showing how much of Monday's opening gap you could already see on Solana — and when.

> **Live Demo:** Local `wrangler dev` + D1 verified (public deployment URL pending release) · Observational analytics only — not financial advice.

## When Did Solana Know? (Verified Across 18 Shared Weekends)

Evaluating tokenized stocks right before `09:30 ET` mixes weekend price discovery with US pre-market copying (`04:00 ET`) and Sunday evening equity futures (`18:00 ET`). Measuring 4h volume-weighted average prices adjusted for Friday's closing basis at each session boundary isolates **true weekend pricing** across 9 liquid Solana pools:

| Checkpoint | Direction Right | Solana Avg Miss | "No Change" Guess Miss | Shared Weekends |
| --- | --- | --- | --- | --- |
| **Fri 20:00 ET** *(after-hours over)* | **65.8%** (`100/152`) | `1.78%` | `1.92%` | `18` |
| **Sun 18:00 ET** *(before futures reopen)* | **62.3%** (`94/151`) | `1.70%` | `1.88%` | `18` |
| **Mon 04:00 ET** *(before pre-market)* | **76.3%** (`116/152`) | `1.33%` | `1.92%` | `18` |
| **Mon 09:30 ET** *(open; pre-market known)* | **82.2%** (`125/152`) | `0.74%` | `1.92%` | `18` |

*Weekends are shared across stocks, so treat this as 18 shared weekends (with Wilson 95% confidence intervals reported in the UI), not 152 independent tests.*

![Weekend Tape Leaderboard Desktop](docs/screenshots/dashboard-desktop.png)

## How Coingecko API is used

**Data by CoinGecko API.** Weekend Tape connects to CoinGecko Onchain API in three modes (`pro` via `x-cg-pro-api-key`, `x402`, or `public` fallback) in [`src/coingecko/client.ts`](src/coingecko/client.ts):

- **Pool Discovery, Reserves & Slippage (`/onchain/search/pools`, `/onchain/networks/solana/pools/{pool}`):** Resolves verified Solana mints, DEX venues (`raydium-clmm`, `manifest`), current USD price, 24h turnover, and pool liquidity (`reserve_in_usd`) to flag thin pools (`< $200K`) and estimate `$1,000` and `$10,000` weekend buy/sell price impacts.
- **Historical & Cron OHLCV Ingestion (`/onchain/networks/solana/pools/{pool}/ohlcv/hour`):** Backfills paginated 1,000-bar hourly candles and syncs every 15 minutes (`*/15 * * * *`) across all four checkpoints without lookahead.

## How Solana is used

Solana serves as the 24/7 continuous price-discovery venue for tokenized US equities while Wall Street exchanges are closed (`Friday 16:00 ET` or `13:00 ET` half-days -> `Monday 09:30 ET` or `Tuesday 09:30 ET` after holidays):

- **Primary Track (xStocks on Raydium CLMM):** 9 high-liquidity pools (`NVDAx`, `CRCLx`, `TSLAx`, `SPYx`, `GOOGLx`, `METAx`, `COINx`, `MSTRx`, `AAPLx`; `$310K`–`$2.54M` observed liquidity).
- **Cross-Issuer Comparison Track (Ondo on Manifest):** `NVDAon` and `TSLAon` tracked side-by-side against `NVDAx` and `TSLAx` to contrast deep AMM pools against thin order books.

All verified mint addresses and pool addresses are cataloged in [`docs/UNIVERSE.md`](docs/UNIVERSE.md).

## Features

- **When Did Solana Know? Hero & Checkpoint Leaderboard (`/`):** 4-checkpoint ladder SVG with a 50% coin-flip line, Wilson 95% intervals, checkpoint tabs (`Mon 04:00 ET` default), cross-issuer comparison, and plain-language metrics.
- **Per-Stock Deep-Dive & Weekend Liquidity (`/stocks/:symbol`):** Checkpoint-by-checkpoint accuracy breakdown, weekend-by-weekend gap history SVG, sibling issuer comparison, and `$1,000` / `$10,000` weekend order price-impact estimates.
- **Live Weekend Tape (`/live`):** Real-time Solana implied gaps during market closures, or a recap of last weekend alongside upcoming Friday open timing during regular US hours.
- **Monday Morning Notes & 1200x630 PNG Cards (`/notes`, `/notes/:id`, `/notes/:id/card.png`):** Deterministic Monday debriefs leading with the checkpoint progression, X thread drafts, Open Graph metadata (`og:image` / `twitter:image`), and Worker-rendered 1200x630 PNG share cards via `@resvg/resvg-wasm`.

## Quick Start

```bash
npm install
cp .env.example .dev.vars   # set COINGECKO_API_KEY, COINGECKO_API_MODE=pro, ADMIN_TOKEN
npx wrangler d1 migrations apply weekend-tape-db --local
npm run typecheck && npm test
npx wrangler dev --port 8787 --test-scheduled
```

Then seed history with your configured `ADMIN_TOKEN`:

```bash
curl -X POST "http://127.0.0.1:8787/api/sync?full=1" -H "x-admin-token: $ADMIN_TOKEN"
```

## Documentation

- [`docs/UNIVERSE.md`](docs/UNIVERSE.md) — Verified Solana tokens, mints, pools, liquidity, and earliest OHLCV timestamps
- [`docs/METHODOLOGY.md`](docs/METHODOLOGY.md) — Checkpoints, NYSE calendar, zero-lookahead rule, clustering, and limitations
- [`docs/CHECKS.md`](docs/CHECKS.md) — Hand-verified real `TSLAx` calculations across all four checkpoints
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Worker, D1 schema, cron flow, and route map
- [`docs/DEMO.md`](docs/DEMO.md) — 3-minute walkthrough script

## License

[MIT](LICENSE) · Data by CoinGecko API
