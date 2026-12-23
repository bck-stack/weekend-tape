# Weekend Tape — Solana's Tokenized Stocks vs. Wall Street's Open

[![CI](https://github.com/bck-stack/weekend-tape/actions/workflows/ci.yml/badge.svg)](https://github.com/bck-stack/weekend-tape/actions/workflows/ci.yml)

**For the judges**

- Solana's tokenized US stocks (`TSLAx`, `NVDAx`, `SPYx`, and peers) trade continuously on Raydium while US exchanges are shut (`Fri 16:00 ET -> Mon 09:30 ET`).
- Weekend Tape measures how accurately those Solana pools price Monday's opening equity gap across four session checkpoints (`Fri 20:00 ET`, `Sun 18:00 ET` before CME futures reopen, `Mon 04:00 ET` before US pre-market, and `Mon 09:30 ET`), stripping out Friday's closing basis and flagging thin pools.
- Across `<!--n:weekends-->76<!--/n-->` shared weekends (July 2025 to now, `11` tracked pools), Solana pointed the right way `<!--n:sun_rate-->61.4%<!--/n-->` before Sunday futures reopened and `<!--n:mon4_rate-->74.4%<!--/n-->` before US pre-market. On Sunday its average miss (`<!--n:sun_miss-->1.53%<!--/n-->`) is barely better than assuming no change (`<!--n:sun_zero-->1.58%<!--/n-->`); by `04:00 ET` Monday it misses `<!--n:less_miss-->30%<!--/n-->` less (`<!--n:mon4_miss-->1.12%<!--/n-->` vs `<!--n:mon4_zero-->1.60%<!--/n-->`). The weekend price earns its keep overnight, once futures trade. Numbers as of <!--n:asof-->14 Dec 2026<!--/n-->; the live site re-scores after every weekend.
- **Hour by hour:** the home page draws the average miss against Monday's open at every hour of the weekend, next to the no-change guess, using only candles finished by each hour ([`/api/curve`](https://weekend-tape.vercel.app/api/curve)). On 14 Dec, across 77 weekends (429 readings): from Friday's close until CME futures reopen on Sunday 18:00 ET the weekend price is no better than assuming nothing changes (within 8% either way at every hour); once futures trade the miss falls, to about a third less at 04:00 ET Monday and 64% less in the last hour before the open. The site states these numbers from the live data.
- **Is it luck?** Each of those gains comes with a 95% range from 2,000 resamples of whole weekends, and the test is repeated on the earlier and the later half of the weekends. On 14 Dec: Sunday noon, before futures, 5% (−8% to 15%), the same as no change; 04:00 ET Monday 32% (20% to 42%), better on 58 of 77 weekends and in both halves (45%, 28%); the last hour 64% (56% to 70%), 73 of 77 weekends. Shown under the curve and in [`/api/curve`](https://weekend-tape.vercel.app/api/curve) (`robustness`).
- **Sealed before the open:** after each checkpoint (`Fri 20:00`, `Sun 18:00`, `Mon 04:00 ET`) the readings are written to Solana devnet as a Memo holding the SHA-256 of the exact JSON the site serves, before Monday's open, so nobody (me included) can tune a reading after seeing the open. All three checkpoints for 11–14 Dec were sealed before Monday's open and scored 7/8 (87.5%, avg miss 0.62% vs 0.65%). Check one: `npm run verify-seal -- <transaction>`; every seal is listed on [`/monday`](https://weekend-tape.vercel.app/monday).
- **Live link:** [weekend-tape.vercel.app](https://weekend-tape.vercel.app) (refreshed from CoinGecko every 6 hours; hosting notes in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md#production-hosting)).
- **Monday Call:** [weekend-tape.vercel.app/monday](https://weekend-tape.vercel.app/monday): live countdown, Solana's implied Monday open per stock, last Monday scored against the real open, and the biggest gaps on record. Every judging criterion with its evidence: [`docs/JUDGES.md`](docs/JUDGES.md).
- **Demo video:** [Watch on YouTube (1:48)](https://youtu.be/jrpzWsLP-ZM) ([3-minute script](docs/DEMO.md)).

### Try it in 2 minutes

- **Without running code:** Open the live link above, inspect the `"When Did Solana Know?"` four-bar ladder on `/`, switch leaderboard tabs (`Sun 18:00 ET` vs `Mon 04:00 ET`), click `TSLAx` for weekend-by-weekend slippage, and open `/notes` for the Monday scorecard & PNG card.
- **Run offline with recorded fixtures (no API key needed):**
  ```bash
  git clone https://github.com/bck-stack/weekend-tape.git
  cd weekend-tape
  npm install
  npm run typecheck && npm test
  ```
  Expected output summary:
  ```text
   Test Files  24 passed (24)
        Tests  157 passed (157)
  ```
- **Run live with your CoinGecko key (Analyst/Pro, or a free Demo key with `COINGECKO_API_MODE=demo`):**
  ```bash
  cp .env.example .dev.vars   # set COINGECKO_API_KEY, COINGECKO_API_MODE (pro or demo), ADMIN_TOKEN
  npx wrangler d1 migrations apply weekend-tape-db --local
  npx wrangler dev --port 8787 --test-scheduled
  curl -X POST "http://127.0.0.1:8787/api/sync?full=1" -H "x-admin-token: $(grep ^ADMIN_TOKEN= .dev.vars | cut -d= -f2)"
  ```

## When Did Solana Know? (Verified Across <!--n:weekends-->76<!--/n--> Shared Weekends)

Evaluating tokenized stocks right before `09:30 ET` mixes weekend price discovery with US pre-market copying (`04:00 ET`) and Sunday evening equity futures (`18:00 ET`). Measuring 4h volume-weighted average prices adjusted for Friday's closing basis at each session boundary isolates **true weekend pricing** across 9 liquid Solana pools:

| Checkpoint | Direction Right | Solana Avg Miss | "No Change" Guess Miss | Shared Weekends |
| --- | --- | --- | --- | --- |
| **Fri 20:00 ET** *(after-hours over)* | **<!--n:fri_rate-->60.2%<!--/n-->** (`<!--n:fri_hits-->257/427<!--/n-->`) | `<!--n:fri_miss-->1.59%<!--/n-->` | `<!--n:fri_zero-->1.60%<!--/n-->` | `<!--n:fri_weekends-->76<!--/n-->` |
| **Sun 18:00 ET** *(before futures reopen)* | **<!--n:sun_rate-->61.4%<!--/n-->** (`<!--n:sun_hits-->261/425<!--/n-->`) | `<!--n:sun_miss-->1.53%<!--/n-->` | `<!--n:sun_zero-->1.58%<!--/n-->` | `<!--n:sun_weekends-->76<!--/n-->` |
| **Mon 04:00 ET** *(before pre-market)* | **<!--n:mon4_rate-->74.4%<!--/n-->** (`<!--n:mon4_hits-->317/426<!--/n-->`) | `<!--n:mon4_miss-->1.12%<!--/n-->` | `<!--n:mon4_zero-->1.60%<!--/n-->` | `<!--n:mon4_weekends-->76<!--/n-->` |
| *Mon 09:30 ET (reference: includes US pre-market)* | <!--n:open_rate-->84.1%<!--/n--> (`<!--n:open_hits-->361/429<!--/n-->`) | `<!--n:open_miss-->0.62%<!--/n-->` | `<!--n:open_zero-->1.59%<!--/n-->` | `<!--n:open_weekends-->77<!--/n-->` |

*Weekends are shared across stocks, so treat this as <!--n:weekends-->76<!--/n--> shared weekends (with Wilson 95% confidence intervals reported in the UI), not <!--n:pairs-->426<!--/n--> independent tests.*

![Weekend Tape Leaderboard Desktop](docs/screenshots/dashboard-desktop.png)
![Weekend Tape Monday Note Desktop](docs/screenshots/monday-note-desktop.png)
![Weekend Tape Live Tape Mobile](docs/screenshots/live-mobile.png)

## How Coingecko API is used

**Data by CoinGecko API.** Weekend Tape connects to CoinGecko Onchain API in three modes (`pro` via `x-cg-pro-api-key`, `demo` via `x-cg-demo-api-key`, or `public` fallback) in [`src/coingecko/client.ts`](src/coingecko/client.ts):

- **Pool Discovery, Reserves & Slippage (`/onchain/search/pools`, `/onchain/networks/solana/pools/{pool}`):** Resolves verified Solana mints, DEX venues (`raydium-clmm`, `manifest`), current USD price, 24h turnover, and pool liquidity (`reserve_in_usd`) to flag thin pools (`< $200K`) and estimate `$1,000` and `$10,000` weekend buy/sell price impacts.
- **Historical & Cron OHLCV Ingestion (`/onchain/networks/solana/pools/{pool}/ohlcv/hour`):** Backfills paginated 1,000-bar hourly candles and syncs every 6 hours (`15 0,6,12,18 * * *`) across all four checkpoints without lookahead.

## How Solana is used

Solana serves as the 24/7 continuous price-discovery venue for tokenized US equities while Wall Street exchanges are closed (`Friday 16:00 ET` or `13:00 ET` half-days -> `Monday 09:30 ET` or `Tuesday 09:30 ET` after holidays):

- **Primary Track (xStocks on Raydium CLMM):** 9 high-liquidity pools (`NVDAx`, `CRCLx`, `TSLAx`, `SPYx`, `GOOGLx`, `METAx`, `COINx`, `MSTRx`, `AAPLx`; `$310K`–`$2.54M` observed liquidity).
- **Ondo tokens (`NVDAon`, `TSLAon`):** also tracked, but their Solana pools are too thin to price reliably today, so every page shows "No reliable pool price" for them instead of a number (any basis beyond ±20% or reserve under $5,000 is flagged, not shown).

- **Pre-open seals on Solana:** after each checkpoint passes, the refresh job writes `weekend-tape:v1:<weekend>:<checkpoint>:<sha256>` to Solana devnet with the Memo program, signed with WebCrypto Ed25519 (no SDK) and only while Monday's open is still ahead ([`src/seal/weekendSeal.ts`](src/seal/weekendSeal.ts)). The hashed JSON is served byte for byte at `/api/seals/<weekend>/<checkpoint>.json`; `npm run verify-seal -- <transaction>` reads the memo from a public RPC, recomputes the hash and checks the block time against the open.

All verified mint addresses and pool addresses are cataloged in [`docs/UNIVERSE.md`](docs/UNIVERSE.md).

## Features

- **When Did Solana Know? Hero & Checkpoint Leaderboard (`/`):** 4-checkpoint ladder SVG (with dedicated 375px mobile card layout) and 50% coin-flip line, Wilson 95% intervals, checkpoint tabs (`Mon 04:00 ET` default), and plain-language metrics.
- **Per-Stock Deep-Dive & Weekend Liquidity (`/stocks/:symbol`):** Checkpoint-by-checkpoint accuracy breakdown, weekend-by-weekend gap history SVG, short sibling issuer sample note (comparison shown once both issuers reach ≥4 weekends), and `$1,000` / `$10,000` weekend order price-impact estimates.
- **Live Weekend Tape (`/live`):** Real-time Solana implied gaps during market closures, or a recap of last weekend alongside upcoming Friday open timing during regular US hours.
- **Every Night Overnight Study (`/overnight`, `/api/overnight`):** Applies the exact basis-adjusted zero-lookahead method across `291` weekday overnight closures (`1,627` primary pairs — nearly `4x` more data points than weekends).
- **News-Moment Reaction Speed (`/events`, `/api/events`, [`docs/EVENTS.md`](docs/EVENTS.md)):** Tracks real 5-minute CoinGecko prices around 4 out-of-session catalysts (Tesla Q3, NVIDIA Q3 FY27, BLS Jobs, BLS CPI) to measure minutes to 50% and 80% repricing (intraday releases such as FOMC at 14:00 ET are excluded).
- **Embeddable Live Widget ([`/widget`](https://weekend-tape.vercel.app/widget) builder with live preview, `/embed/:symbol`, `/widget.js`):** Drop-in newsletter `<iframe>` and `<script>` badge showing live implied Monday opens with CoinGecko attribution. Working example on a separate domain: [weekend-tape-embed-demo.vercel.app](https://weekend-tape-embed-demo.vercel.app) (source: [`examples/embed-demo/index.html`](examples/embed-demo/index.html)).
- **Monday Morning Notes, PNG Cards & Ready Thread (`/notes`, `/notes/:id`, `/notes/:id/card.png`):** Deterministic Monday debriefs, 1200x630 PNG share cards via `@resvg/resvg-wasm`, and pre-formatted `@coingecko_api` / `@superteam` X threads ([latest draft](docs/MONDAY-THREAD-LATEST.md)).

## Quick Start

```bash
npm install
cp .env.example .dev.vars   # set COINGECKO_API_KEY, COINGECKO_API_MODE (pro or demo), ADMIN_TOKEN
npx wrangler d1 migrations apply weekend-tape-db --local
npm run typecheck && npm test
npx wrangler dev --port 8787 --test-scheduled
```

Then seed history with your configured `ADMIN_TOKEN`:

```bash
curl -X POST "http://127.0.0.1:8787/api/sync?full=1" -H "x-admin-token: $(grep ^ADMIN_TOKEN= .dev.vars | cut -d= -f2)"
```

## Honest Limits

- **History starts with each pool:** a full sync pages CoinGecko's hourly candles back to each pool's first candle (`AAPLx` and `GOOGLx` from June–July 2025, `TSLAx`, `SPYx` and `CRCLx` from February 2026, `NVDAx` from May 2026), so the stocks have different sample lengths; weekends are shared market events across stocks rather than independent trials.
- **Universe size:** Covers the 9 liquid Raydium CLMM xStocks pools (`$310K`–`$2.54M` liquidity) plus 2 sparse Ondo Manifest pools (`NVDAon`, `TSLAon`) for contrast; illiquid meme tickers like `bTSLA` are excluded.
- **Reserve-based slippage model:** Weekend `$1,000` / `$10,000` order impacts are estimated from CoinGecko `reserve_in_usd` (`L = reserve / 2`) rather than real-time Jupiter CLMM tick routing.
- **Small event-study sample (`4` catalysts):** The `/events` reaction-speed study covers only `4` out-of-session 2026 catalysts (2 after-hours earnings, 2 pre-market BLS macro releases; intraday releases like FOMC are excluded) and is descriptive rather than statistically powered.
- **Not investment advice:** Observational study only.

## Documentation

- [`docs/EVIDENCE.md`](docs/EVIDENCE.md) — Recorded API fixtures (with URLs + timestamps) and exact commands reproducing every number
- [`docs/UNIVERSE.md`](docs/UNIVERSE.md) — Verified Solana tokens, mints, pools, liquidity, and earliest OHLCV timestamps
- [`docs/METHODOLOGY.md`](docs/METHODOLOGY.md) — Checkpoints, NYSE calendar, zero-lookahead rule, clustering, and limitations
- [`docs/CHECKS.md`](docs/CHECKS.md) — Hand-verified real `TSLAx` calculations across all four checkpoints
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — Worker, D1 schema, cron flow, and route map
- [`docs/DEMO.md`](docs/DEMO.md) — 3-minute walkthrough script

## License

[MIT](LICENSE) · Data by CoinGecko API
