# Evidence & Reproducibility Log

Every metric displayed by Weekend Tape is computed from real CoinGecko Onchain API hourly OHLCV candles and Yahoo Finance daily US equity bars, never from synthetic prices.

## Recorded API Fixtures (`fixtures/`)

All unit and integration tests run offline against real HTTP 200 OK JSON payloads recorded on **2026-12-02** with their request URL and UTC timestamp preserved in each file:

| Fixture File | Source | Request URL | Recorded At (UTC) |
| --- | --- | --- | --- |
| `fixtures/tslax_pool.json` | CoinGecko Pro | `https://pro-api.coingecko.com/api/v3/onchain/networks/solana/pools/8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF` | `2026-12-02T18:31:17.572Z` |
| `fixtures/tslax_ohlcv_hour.json` | CoinGecko Pro | `.../ohlcv/hour?aggregate=1&limit=168` | `2026-12-02T18:31:18.000Z` |
| `fixtures/tslax_ohlcv_1000h.json` | CoinGecko Pro | `.../ohlcv/hour?aggregate=1&limit=1000` | `2026-12-02T18:36:59.233Z` |
| `fixtures/stock_tsla_yahoo.json` | Yahoo Finance v8 | `https://query1.finance.yahoo.com/v8/finance/chart/TSLA?range=3mo&interval=1d` | `2026-12-02T18:31:18.476Z` |
| `fixtures/discovery_*.json` (12 files) | CoinGecko Pro | `https://pro-api.coingecko.com/api/v3/onchain/search/pools?query=<SYM>&network=solana&page=1` | `2026-12-02T18:31:19Z` – `18:31:24Z` |

## Reproducing the Headline Numbers

1. **Four-checkpoint D1 backfill & pooled ladder (`18` shared weekends, `11` pools):**
   ```bash
   npx wrangler d1 migrations apply weekend-tape-db --local
   npx wrangler dev --port 8787 --test-scheduled
   curl -X POST "http://127.0.0.1:8787/api/sync?full=1" -H "x-admin-token: $(grep ^ADMIN_TOKEN= .dev.vars | cut -d= -f2)"
   curl "http://127.0.0.1:8787/api/leaderboard?checkpoint=sun_pre_futures"
   ```
   Observed output of the full backfill run on 3 Dec 2026 13:30 UTC (`tokensSynced: 11`, `gapsComputed: 1144`, `errors: []`), the same rows the live leaderboard ([weekend-tape.vercel.app/api/leaderboard](https://weekend-tape.vercel.app/api/leaderboard)) was built from:
   - `Fri 20:00 ET`: `67.1%` (`102/152`), avg miss `1.79%` vs `"no change"` `1.92%`
   - `Sun 18:00 ET`: `62.3%` (`94/151`), avg miss `1.71%` vs `"no change"` `1.88%`
   - `Mon 04:00 ET`: `77.0%` (`117/152`), avg miss `1.33%` vs `"no change"` `1.92%`
   - `Mon 09:30 ET`: `82.9%` (`126/152`), avg miss `0.74%` vs `"no change"` `1.92%`

2. **Hand-checked `TSLAx` Nov 27–30 weekend & liquidity impact calculations:**
   ```bash
   npx vitest run tests/metrics.test.ts
   ```
   See `docs/CHECKS.md` for line-by-line spreadsheet verification of every candle and basis adjustment.
