# Weekend Tape Architecture

Weekend Tape is written as a self-contained **Cloudflare Worker** (D1 storage, PNG cards via **@resvg/resvg-wasm**) that runs unchanged under `wrangler dev`. The public site runs the same handler on **Vercel** with a **Turso** (libSQL) database and a six-hour refresh; see [Production hosting](#production-hosting).

## System Flow

```mermaid
flowchart LR
  CG["CoinGecko Onchain API (Pro / Demo / Public)"] --> SYNC["Protected Sync (6-hour refresh, CRON_SECRET / x-admin-token)"]
  YF["Yahoo Finance v8 Daily Chart API"] --> SYNC
  CAL["NYSE Calendar (09:30-16:00 ET, Holidays, Half-Days)"] --> ENG["Checkpoint & Zero-Lookahead Metrics Engine"]
  SYNC --> D1["TAPE_DB (D1 locally, Turso in production)"]
  D1 --> ENG
  ENG --> D1
  D1 --> NOTE["Deterministic Monday Note + @resvg/resvg-wasm 1200x630 PNG"]
  NOTE --> D1
  D1 --> WEB["SSR Leaderboard / Live Tape / Stock Pages"]
```

## Components

| Module | Purpose |
| --- | --- |
| [`src/coingecko/client.ts`](../src/coingecko/client.ts) | 3-mode (`pro`, `demo`, `public`) CoinGecko Onchain client for Solana pools and paginated hourly OHLCV candles |
| [`src/universe/tokens.ts`](../src/universe/tokens.ts) | Verified 9 xStocks Raydium CLMM pools + 2 Ondo Manifest comparison pools |
| [`src/market/calendar.ts`](../src/market/calendar.ts) | `America/New_York` DST-aware calendar covering 2025–2026 NYSE holidays and 13:00 ET early closes |
| [`src/market/yahoo.ts`](../src/market/yahoo.ts) | Daily US equity OHLC fetcher aligned to ET trading dates |
| [`src/metrics/engine.ts`](../src/metrics/engine.ts) | Four-checkpoint ladder (`Fri 20:00`, `Sun 18:00`, `Mon 04:00`, `Mon 09:30 ET`), Wilson 95% intervals, and weekend clustering |
| [`src/metrics/liquidity.ts`](../src/metrics/liquidity.ts) | Constant-product `$1,000` / `$10,000` weekend buy/sell price-impact estimator from CoinGecko `reserve_in_usd` |
| [`src/storage/tapeStore.ts`](../src/storage/tapeStore.ts) | `TapeStore` interface with chunked idempotent `D1TapeStore` and `MemoryTapeStore` |
| [`src/sync/backfill.ts`](../src/sync/backfill.ts) | Incremental & full history backfill across all 4 checkpoints + real-time weekend snapshot builder |
| [`src/notes/mondayNote.ts`](../src/notes/mondayNote.ts) & [`cardPng.ts`](../src/notes/cardPng.ts) | Deterministic Monday Note builder, X thread draft, 1200x630 SVG & `@resvg/resvg-wasm` PNG card renderer |
| [`src/web/`](../src/web/dashboard.ts) | Server-rendered HTML pages (`/`, `/live`, `/stocks/:symbol`, `/notes`, `/methodology`) with Open Graph image tags |

## Production hosting

The code is a Cloudflare Worker and runs unchanged under `wrangler dev` (local D1) for anyone reproducing the study. The public site at [weekend-tape.vercel.app](https://weekend-tape.vercel.app) runs the same handler on Vercel:

- [`vercel/entry.ts`](../vercel/entry.ts) turns Vercel's Node.js request into the Worker's `fetch(Request)` call and back, streaming the response.
- [`vercel/d1.ts`](../vercel/d1.ts) gives the code the D1 calls it uses (`prepare().bind().all/first/run`, `batch`) on top of a Turso (libSQL, SQLite-compatible) database, so every query and migration is the same SQL.
- [`vercel/build.mjs`](../vercel/build.mjs) bundles it with esbuild into Vercel's Build Output format; [`vercel/migrate.mjs`](../vercel/migrate.mjs) applies `migrations/*.sql` to Turso once each.
- The six-hour refresh is `GET /api/cron/sync` with `Authorization: Bearer $CRON_SECRET`. Vercel's Hobby plan allows one cron a day, so Vercel calls it daily at 12:00 UTC as a fallback and an external timer on an always-on Linux host calls it at 00:15, 06:15, 12:15 and 18:15 UTC. Every weekend checkpoint is read and sealed before the open at these times.
- [`vercel/edge-cache.ts`](../vercel/edge-cache.ts) lets Vercel's CDN answer repeat page views for 5 to 30 minutes (images longer), so they do not run the function again.

Measured load for a month at the earlier 15-minute rate: about 2,900 refreshes and a few thousand page views, roughly 0.3 million rows written and 13 million rows read on Turso (free tier: 10 million and 500 million).

## Keeping requests cheap

Each refresh and page view is kept small, which mattered on the Cloudflare Free plan (a few milliseconds of CPU per request) and keeps database writes low on any host. Four rules (measured with `wrangler tail` on the Worker):

- **The regular refresh re-scores only recent weekends.** A weekend's score never changes once its Friday close and Monday open are stored, so the cron re-evaluates the weekends that closed in the last 16 days (plus the live one) and reads candles from a day before the earliest of them. The full six-month rebuild (`POST /api/sync?full=1`) is a one-off backfill.
- **The live table reads one week of candles, not six months.** It needs only the Friday close candle and the hours since.
- **Unchanged rows are not rewritten.** Every upsert ends with a `WHERE ... IS NOT excluded...` guard, so re-sending the same candles, daily bars or weekend scores writes nothing; only new candles and changed scores count as writes.
- **Expensive results are computed once and kept in the database** (`computed_cache`, migration `0002`): leaderboard summaries for 30 minutes, the live table for 5 minutes, the overnight study for 3 hours, and each Monday card PNG until the note is rewritten. If the cache cannot be read, the page computes the answer directly.

Measured on the Worker: cached pages use 6–15 ms of CPU; the first card render about 330 ms, later requests for the same card about 6 ms.

## HTTP Routes

- `GET /` — "When did Solana know?" hero chart, checkpoint tabs (`Mon 04:00 ET` default), plain-language leaderboard, cross-issuer table
- `GET /live` — Real-time weekend implied gaps or last weekend recap outside market closures
- `GET /stocks/:symbol` — All-checkpoint breakdown, `$1K`/`$10K` weekend liquidity table, gap history chart, statistical detail
- `GET /notes`, `GET /notes/:id`, `GET /notes/:id/card.png` — Monday Note archive, thread drafts, and 1200x630 PNG social cards
- `GET /methodology` — Four-checkpoint lookahead, clustering, and limitation rules
- `GET /api/health`, `GET /api/live`, `GET /api/leaderboard`, `GET /api/gaps` — Public read-only JSON endpoints
- `POST /api/sync`, `POST /api/notes/generate` — Protected write actions requiring header `x-admin-token` matching `ADMIN_TOKEN`
