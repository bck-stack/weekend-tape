# Weekend Tape on one page: each judging criterion and where to check it

## Try it in 3 minutes

| Minute | Do this | You should see |
|---|---|---|
| 0–1 | Open https://weekend-tape.vercel.app/monday | A live countdown to Monday's open, Solana's implied open for every tokenized stock, and last Monday scored against the real open (Share on X, PNG card) |
| 1–2 | Scroll to "Biggest Monday gaps on record" | The largest real opening gaps and what Solana said at Fri 20:00, Sun 18:00, Mon 04:00 and Mon 09:30 ET |
| 2–3 | Open https://weekend-tape.vercel.app and https://weekend-tape-embed-demo.vercel.app | The four-checkpoint ladder and leaderboard; the live widget embedded on another site |

## Judging criteria

| Criterion | What Weekend Tape shows | Where |
|---|---|---|
| Usefulness | Anyone holding US stocks or tokenized stocks sees on Saturday what Solana expects for Monday's open, and how often Solana has been right | [/monday](https://weekend-tape.vercel.app/monday), [/](https://weekend-tape.vercel.app) |
| CoinGecko data at work | Hourly pool OHLCV and pool reserves for 11 tokenized-stock pools drive every number: implied gaps, volume-weighted pre-open prices, liquidity warnings; refreshed every 15 minutes | README "How the CoinGecko API is used", [`docs/ARCHITECTURE.md`](ARCHITECTURE.md) |
| Execution | Live site re-scores after every weekend; 157 offline tests on recorded real responses; no look-ahead (a candle counts only if it closed before the checkpoint) | README "Try it in 2 minutes", [/methodology](https://weekend-tape.vercel.app/methodology) |
| Solana integration | Reads Solana DEX pools (Raydium) of xStocks and Ondo tokens: on-chain prices and depth are the whole signal; every checkpoint's readings are sealed on Solana devnet (Memo, SHA-256) before Monday's open, so a reading cannot be tuned after the fact | [Live Tape](https://weekend-tape.vercel.app/live), seals on [`/monday`](https://weekend-tape.vercel.app/monday), `npm run verify-seal` |
| Design and demo | One question answered on one page; share card for each Monday; embeddable widget | [`docs/DEMO.md`](DEMO.md), [/notes](https://weekend-tape.vercel.app/notes) |
| Track lens: original, accurate, shareable | Measures what no price site shows: when, during the weekend, Solana already knew Monday's gap; reports misses and thin pools instead of hiding them; 95% Wilson intervals and shared-weekend counts; a share card for every Monday | [/monday](https://weekend-tape.vercel.app/monday), [/notes](https://weekend-tape.vercel.app/notes) |

## Built from 1 Dec 2026

The whole project was built during the hackathon (first commit 2 Dec 2026).
