# Weekend Tape Methodology

**"Wall Street closes for the weekend. Its stocks keep trading on Solana. Weekend Tape shows how much of Monday's opening gap you could already see on Solana — and when."**

## 1. Why Four Checkpoints Matter (Futures & Pre-Market Boundaries)

Measuring tokenized stocks only right before Monday `09:30 ET` mixes genuine weekend price discovery with simple price copying:

- **CME equity index futures** (S&P 500, Nasdaq 100) reopen **Sunday at `18:00 ET`**.
- **US pre-market stock trading** opens **Monday at `04:00 ET`**.

Once those public US markets are live, Solana arbitrageurs mostly mirror visible quotes. To isolate **when Solana knew independently**, Weekend Tape freezes the Solana reading at four distinct checkpoints:

1. **Fri `20:00 ET` (`fri_after_hours`)**: Friday US equity close `+ 4h` (normal Friday after-hours session ends at `20:00 ET`; captures immediate post-bell reaction right before the weekend quiet).
2. **Sun `18:00 ET` (`sun_pre_futures`)**: Sunday evening right before CME futures reopen. Before this instant, no US equity venue or equity index future is open anywhere in the world — Solana is the only continuous market pricing weekend news.
3. **Mon `04:00 ET` (`mon_pre_market`)**: Early Monday morning right before US pre-market equity books open (default leaderboard view).
4. **Mon `09:30 ET` (`mon_pre_open`)**: Regular opening bell parity check showing convergence onto the opening print.

## 2. US Equity Calendar & Zero-Lookahead Rule

- NYSE Regular Trading Hours (`09:30–16:00 ET`) plus 2025–2026 holidays and `13:00 ET` half-days come from [NYSE official hours & calendars](https://www.nyse.com/markets/hours-calendars) and convert accurately between EST and EDT (`America/New_York`).
- CoinGecko Onchain hourly bars cover `[ts, ts + 3600)`. A candle is only included in a checkpoint average when **`ts + 3600 <= checkpointUtc`**, guaranteeing zero post-cutoff leakage (and excluding the `09:00–10:00 ET` bar on Monday opens).
- Windows with zero trading volume prior to a checkpoint are excluded from pooled averages at that checkpoint.

## 3. Friday Basis Adjustment & "No Change" Guess Baseline

- **Friday Closing Basis**: Tokenized stocks can trade at a small persistent premium or discount on Friday close (`T_fri / S_fri`). Dividing out that Friday ratio computes `impliedGap = (VWAP_4h / T_fri) - 1`, so a steady Friday basis never masquerades as a weekend move.
- **Plain Evaluation Metrics**:
  - **Direction Right %**: Share of windows where Solana's implied gap sign matches Monday's actual opening gap sign (`actual != 0`).
  - **Solana Avg Miss**: Mean absolute percentage difference `|impliedGap - actualGap|`.
  - **"No Change" Guess Miss**: Error of naively guessing `0%` change every Monday (`|actualGap|`). If Solana's average miss is smaller than the "no change" guess miss, on-chain pricing beats a zero-gap naive baseline.

## 4. Clustering, Confidence Intervals & Limitations

- **Shared Weekend Clustering**: Stocks tend to gap together on Monday mornings. Across `9` tracked xStocks and `<!--n:weekends-->76<!--/n-->` weekends (as of <!--n:asof-->14 Dec 2026<!--/n-->), `<!--n:pairs-->426<!--/n-->` stock-weekend observations at Mon 04:00 ET represent **<!--n:weekends-->76<!--/n--> shared weekends**, not <!--n:pairs-->426<!--/n--> independent coin flips; the live `/methodology` page states the current counts. I always report the distinct weekend count alongside pooled **95% Wilson confidence intervals**.
- **Weekend Liquidity Impact**: Each token page reports CoinGecko pool reserves (`reserve_in_usd`) alongside constant-product `$1,000` and `$10,000` estimated buy/sell price impacts, highlighting thin venues (`< $200K` pool depth or `< $10K` weekend turnover).
- **Sample Limitations**: History starts with each pool (June 2025 to May 2026, by stock), so sample lengths differ by stock; only **9 liquid names** (`Ondo` Manifest CLOB pools have sparse weekend activity). Accuracy statistics require at least `4` completed weekends before appearing in top leaderboard rankings.
- **Pre-open seals**: each checkpoint's readings are hashed (SHA-256) and written to Solana devnet as a Memo after the checkpoint and before Monday's open; the exact JSON is served at `/api/seals/<weekend>/<checkpoint>.json` and `npm run verify-seal -- <transaction>` recomputes the hash and compares the block time with the open.

See [`UNIVERSE.md`](./UNIVERSE.md) for pool addresses and [`CHECKS.md`](./CHECKS.md) for hand-verified examples.
