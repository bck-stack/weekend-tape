# Weekend Tape Architecture

Weekend Tape runs as a self-contained **Cloudflare Worker** backed by **Cloudflare D1** and a 15-minute **Cron Trigger**.

## System Flow

```mermaid
flowchart LR
  CG["CoinGecko Onchain API (Pro / x402 / Public)"] --> SYNC["Sync & Backfill Worker (/api/sync & Cron */15m)"]
  YF["Yahoo Finance v8 Daily Chart API"] --> SYNC
  CAL["NYSE Calendar (09:30-16:00 ET, Holidays, Half-Days)"] --> ENG["Zero-Lookahead Metrics Engine"]
  SYNC --> D1["Cloudflare D1 (TAPE_DB)"]
  D1 --> ENG
  ENG --> D1
  D1 --> NOTE["Monday Note + 1200x630 Card SVG"]
  NOTE --> D1
  OR["OpenRouter (Optional Grounded Polish)"] -.-> NOTE
  D1 --> WEB["SSR Dashboard / Live Tape / Stock Pages"]
```

## Components

| Module | Purpose |
| --- | --- |
| [`src/coingecko/client.ts`](../src/coingecko/client.ts) | 3-mode (`pro`, `x402`, `public`) CoinGecko Onchain client for Solana pools and paginated hourly OHLCV candles |
| [`src/universe/tokens.ts`](../src/universe/tokens.ts) | Verified 9 xStocks Raydium CLMM pools + 2 Ondo Manifest comparison pools |
| [`src/market/calendar.ts`](../src/market/calendar.ts) | `America/New_York` DST-aware calendar covering 2025–2026 NYSE holidays and 13:00 ET early closes |
| [`src/market/yahoo.ts`](../src/market/yahoo.ts) | Daily US equity OHLC fetcher aligned to ET trading dates |
| [`src/metrics/engine.ts`](../src/metrics/engine.ts) | Zero-lookahead 4h VWAP, Friday-basis removal, MAE vs 0% baseline, Pearson r, sample & liquidity flags |
| [`src/storage/tapeStore.ts`](../src/storage/tapeStore.ts) | `TapeStore` interface with chunked idempotent `D1TapeStore` and `MemoryTapeStore` |
| [`src/sync/backfill.ts`](../src/sync/backfill.ts) | Incremental & full history backfill + real-time weekend snapshot builder |
| [`src/notes/mondayNote.ts`](../src/notes/mondayNote.ts) | Grounded Monday Note builder, X thread draft, numeric-verification LLM wrapper, 1200x630 SVG card |
| [`src/web/`](../src/web/dashboard.ts) | Accessible server-rendered HTML pages (`/` leaderboard, `/live`, `/stocks/:symbol`, `/notes`, `/methodology`) |

## HTTP Routes

- `GET /` — Accuracy leaderboard, 0%-gap baseline benchmark, scatter SVG, cross-issuer comparison
- `GET /live` — Real-time weekend implied gaps, volume, sparklines, and liquidity warnings
- `GET /stocks/:symbol` — Per-token gap accuracy chart SVG, sibling issuer link, and full weekend log
- `GET /notes`, `GET /notes/:id`, `GET /notes/:id/card.svg` — Monday Note archive, thread drafts, and 1200x630 social cards
- `GET /methodology` — Summarized lookahead and calibration rules
- `GET /api/health`, `GET /api/live`, `GET /api/leaderboard`, `GET /api/gaps`, `POST /api/sync`, `POST /api/notes/generate`
