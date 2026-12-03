# Weekend Tape Architecture

Weekend Tape runs as a self-contained **Cloudflare Worker** backed by **Cloudflare D1**, a 15-minute **Cron Trigger**, and Worker-side PNG card rendering via **@resvg/resvg-wasm**.

## System Flow

```mermaid
flowchart LR
  CG["CoinGecko Onchain API (Pro / x402 / Public)"] --> SYNC["Protected Sync Worker (Cron */15m + x-admin-token)"]
  YF["Yahoo Finance v8 Daily Chart API"] --> SYNC
  CAL["NYSE Calendar (09:30-16:00 ET, Holidays, Half-Days)"] --> ENG["Checkpoint & Zero-Lookahead Metrics Engine"]
  SYNC --> D1["Cloudflare D1 (TAPE_DB)"]
  D1 --> ENG
  ENG --> D1
  D1 --> NOTE["Deterministic Monday Note + @resvg/resvg-wasm 1200x630 PNG"]
  NOTE --> D1
  D1 --> WEB["SSR Leaderboard / Live Tape / Stock Pages"]
```

## Components

| Module | Purpose |
| --- | --- |
| [`src/coingecko/client.ts`](../src/coingecko/client.ts) | 3-mode (`pro`, `x402`, `public`) CoinGecko Onchain client for Solana pools and paginated hourly OHLCV candles |
| [`src/universe/tokens.ts`](../src/universe/tokens.ts) | Verified 9 xStocks Raydium CLMM pools + 2 Ondo Manifest comparison pools |
| [`src/market/calendar.ts`](../src/market/calendar.ts) | `America/New_York` DST-aware calendar covering 2025–2026 NYSE holidays and 13:00 ET early closes |
| [`src/market/yahoo.ts`](../src/market/yahoo.ts) | Daily US equity OHLC fetcher aligned to ET trading dates |
| [`src/metrics/engine.ts`](../src/metrics/engine.ts) | Four-checkpoint ladder (`Fri 20:00`, `Sun 18:00`, `Mon 04:00`, `Mon 09:30 ET`), Wilson 95% intervals, and weekend clustering |
| [`src/metrics/liquidity.ts`](../src/metrics/liquidity.ts) | Constant-product `$1,000` / `$10,000` weekend buy/sell price-impact estimator from CoinGecko `reserve_in_usd` |
| [`src/storage/tapeStore.ts`](../src/storage/tapeStore.ts) | `TapeStore` interface with chunked idempotent `D1TapeStore` and `MemoryTapeStore` |
| [`src/sync/backfill.ts`](../src/sync/backfill.ts) | Incremental & full history backfill across all 4 checkpoints + real-time weekend snapshot builder |
| [`src/notes/mondayNote.ts`](../src/notes/mondayNote.ts) & [`cardPng.ts`](../src/notes/cardPng.ts) | Deterministic Monday Note builder, X thread draft, 1200x630 SVG & `@resvg/resvg-wasm` PNG card renderer |
| [`src/web/`](../src/web/dashboard.ts) | Server-rendered HTML pages (`/`, `/live`, `/stocks/:symbol`, `/notes`, `/methodology`) with Open Graph image tags |

## Staying inside the Workers CPU budget

The Worker runs on the Cloudflare Free plan, so every request has a small CPU allowance. Three rules keep it there (measured with `wrangler tail` on the live Worker):

- **The 15-minute refresh re-scores only recent weekends.** A weekend's score never changes once its Friday close and Monday open are stored, so the cron re-evaluates the weekends that closed in the last 16 days (plus the live one) and reads candles from a day before the earliest of them. The full six-month rebuild (`POST /api/sync?full=1`) is a one-off backfill.
- **The live table reads one week of candles, not six months.** It needs only the Friday close candle and the hours since.
- **Expensive results are computed once and kept in D1** (`computed_cache`, migration `0002`): leaderboard summaries for 30 minutes, the live table for 5 minutes, the overnight study for 3 hours, and each Monday card PNG until the note is rewritten. If the cache cannot be read, the page computes the answer directly.

Measured on the live Worker: cached pages use 6–15 ms of CPU; the first card render about 330 ms, later requests for the same card about 6 ms.

## HTTP Routes

- `GET /` — "When did Solana know?" hero chart, checkpoint tabs (`Mon 04:00 ET` default), plain-language leaderboard, cross-issuer table
- `GET /live` — Real-time weekend implied gaps or last weekend recap outside market closures
- `GET /stocks/:symbol` — All-checkpoint breakdown, `$1K`/`$10K` weekend liquidity table, gap history chart, statistical detail
- `GET /notes`, `GET /notes/:id`, `GET /notes/:id/card.png` — Monday Note archive, thread drafts, and 1200x630 PNG social cards
- `GET /methodology` — Four-checkpoint lookahead, clustering, and limitation rules
- `GET /api/health`, `GET /api/live`, `GET /api/leaderboard`, `GET /api/gaps` — Public read-only JSON endpoints
- `POST /api/sync`, `POST /api/notes/generate` — Protected write actions requiring header `x-admin-token` matching `ADMIN_TOKEN`
