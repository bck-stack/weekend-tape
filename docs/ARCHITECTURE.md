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

## HTTP Routes

- `GET /` — "When did Solana know?" hero chart, checkpoint tabs (`Mon 04:00 ET` default), plain-language leaderboard, cross-issuer table
- `GET /live` — Real-time weekend implied gaps or last weekend recap outside market closures
- `GET /stocks/:symbol` — All-checkpoint breakdown, `$1K`/`$10K` weekend liquidity table, gap history chart, statistical detail
- `GET /notes`, `GET /notes/:id`, `GET /notes/:id/card.png` — Monday Note archive, thread drafts, and 1200x630 PNG social cards
- `GET /methodology` — Four-checkpoint lookahead, clustering, and limitation rules
- `GET /api/health`, `GET /api/live`, `GET /api/leaderboard`, `GET /api/gaps` — Public read-only JSON endpoints
- `POST /api/sync`, `POST /api/notes/generate` — Protected write actions requiring header `x-admin-token` matching `ADMIN_TOKEN`
