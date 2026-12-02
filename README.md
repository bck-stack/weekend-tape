# Weekend Tape — Do Solana Tokenized Stocks Price Weekend Gaps?

**Weekend Tape** is an empirical analytics engine on **Cloudflare Workers + D1** tracking whether 24/7 Solana tokenized equities (`xStocks` on Raydium CLMM and `Ondo` on Manifest CLOB) predict Wall Street Monday morning opening gaps more accurately than a naive **0% gap baseline**.

> **Live Demo:** Local `wrangler dev` + D1 verified (public deployment URL pending release) · Observational analytics only — not financial advice.

## Key Empirical Findings (Verified Across 18 Weekends, Jul–Nov 2026)

Using strict zero-lookahead hourly candles (completed before `09:30 ET`) adjusted for Friday's closing basis:

- **xStocks Primary Universe (`n = 8–18` weekends per pool):** **72.2%–100.0% direction hit rate**, cutting gap MAE roughly in half relative to predicting 0% change (`TSLAx` 83.3% hit rate, `0.63%` MAE vs `1.48%` baseline; `NVDAx` 88.9% hit rate, `1.05%` MAE vs `3.34%` baseline; `SPYx` 83.3% hit rate, `0.29%` MAE vs `0.61%` baseline).
- **Thanksgiving Early-Close Case Study (`2026-11-27` 13:00 ET -> `2026-11-30` 09:30 ET):** **8/9 primary xStocks** predicted Monday gap direction (`0.86%` model MAE vs `1.73%` zero-gap baseline); `TSLAx` 4h VWAP implied `+3.83%` vs `+3.75%` actual Monday print (`7.4 bps` error).
- **Liquidity Drives Discovery (`xStocks` vs `Ondo`):** `NVDAon` (Manifest CLOB, `n = 2 < 4` minimum sample) scored `10.70%` MAE vs `4.81%` baseline, demonstrating empirically that shallow order books fail zero-baseline benchmarks.

![Weekend Tape Leaderboard Desktop](docs/screenshots/dashboard-desktop.png)

## How Coingecko API is used

**Data by CoinGecko API.** Weekend Tape connects to CoinGecko Onchain API in three modes (`pro` via `x-cg-pro-api-key`, `x402`, or `public` fallback) in [`src/coingecko/client.ts`](src/coingecko/client.ts):

- **Pool Discovery & Metadata (`/onchain/search/pools`, `/onchain/networks/solana/pools/{pool}`):** Resolves verified Solana mints, DEX identifiers (`raydium-clmm`, `manifest`), 24h USD volume, current USD price, and USD pool liquidity (`reserve_in_usd`) for Low Liquidity Warnings (`< $200K`).
- **Historical & Cron OHLCV Ingestion (`/onchain/networks/solana/pools/{pool}/ohlcv/hour`):** Backfills paginated 1,000-bar hourly candles and syncs incrementally every 15 minutes (`*/15 * * * *`) to compute strict zero-lookahead pre-open 4h VWAPs and Friday close basis.

## How Solana is used

Solana serves as the 24/7 continuous price-discovery venue for tokenized US equities while Wall Street exchanges are closed (`Friday 16:00 ET` or `13:00 ET` half-days -> `Monday 09:30 ET` or `Tuesday 09:30 ET` after holidays):

- **Primary Track (xStocks on Raydium CLMM):** 9 high-liquidity pools (`NVDAx`, `CRCLx`, `TSLAx`, `SPYx`, `GOOGLx`, `METAx`, `COINx`, `MSTRx`, `AAPLx`; `$310K`–`$2.54M` observed liquidity).
- **Cross-Issuer Comparison Track (Ondo on Manifest):** `NVDAon` and `TSLAon` tracked side-by-side against `NVDAx` and `TSLAx` to measure issuer liquidity differences on identical underlying equities.

All verified mint addresses and pool addresses are cataloged in [`docs/UNIVERSE.md`](docs/UNIVERSE.md).

## Features

- **Leaderboard & Zero-Gap Baseline Benchmark (`/`):** Ranks qualified pools (`n >= 4` weekends), surfaces Pearson `r`, MAE edge vs predicting 0% gap, parity scatter SVG, and side-by-side issuer tables.
- **Per-Stock Deep-Dive (`/stocks/:symbol`):** Interactive historical gap bar chart + weekend volume overlay SVG, sibling issuer comparison link, and holiday/half-day event badges.
- **Live Weekend Tape (`/live`):** Real-time Solana implied Monday opens, Friday basis adjustments, 48h sparklines, and automatic Low Liquidity Warnings.
- **Automated Monday Morning Notes (`/notes`, `/notes/:id`, `/notes/:id/card.svg`):** Post-open analytical summary, 3-post X/Twitter thread draft, numeric-grounding verifier for optional OpenRouter polish, and 1200x630 share card SVG.

## Quick Start

```bash
npm install
cp .env.example .dev.vars   # set COINGECKO_API_KEY and COINGECKO_API_MODE=pro
npx wrangler d1 migrations apply weekend-tape-db --local
npm run typecheck && npm test
npx wrangler dev --port 8787 --test-scheduled
```

Then seed history in a second terminal:

```bash
curl -X POST "http://127.0.0.1:8787/api/sync?full=1"
```

## Documentation

- [`docs/UNIVERSE.md`](docs/UNIVERSE.md) — Verified Solana tokens, mints, pools, liquidity, and earliest OHLCV timestamps
- [`docs/METHODOLOGY.md`](docs/METHODOLOGY.md) — NYSE calendar, zero-lookahead boundaries, Friday-basis removal, and baseline rules
- [`docs/CHECKS.md`](docs/CHECKS.md) — 3 hand-verified real TSLAx weekend calculations
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Worker, D1 schema, cron flow, and route map
- [`docs/DEMO.md`](docs/DEMO.md) — 3-minute walkthrough script

## License

[MIT](LICENSE) · Data by CoinGecko API
