# Weekend Tape Methodology

Weekend Tape tests a concrete empirical hypothesis: **does 24/7 on-chain trading of Solana tokenized equities predict Wall Street Monday opening gaps more accurately than a naive 0%-gap baseline?**

## 1. US Equity Market Calendar & Weekend Windows

- Regular NYSE/Nasdaq session hours: `09:30–16:00 ET`, converted accurately between EST (`UTC-5`) and EDT (`UTC-4`) using IANA `America/New_York` rules.
- Official 2025–2026 NYSE holidays and `13:00 ET` half-days (Day after Thanksgiving, Day before Independence Day, Christmas Eve) are encoded in [`src/market/calendar.ts`](../src/market/calendar.ts) from the official NYSE schedule: [https://www.nyse.com/markets/hours-calendars](https://www.nyse.com/markets/hours-calendars).
- A **weekend window** spans any multi-day US market closure (`gapDays >= 3`):
  - Standard weekend: Friday `16:00 ET` -> Monday `09:30 ET` (`65.5h`; `64.5h` on DST spring-forward, `66.5h` on DST fall-back).
  - Pre-holiday half-day weekend (e.g., Black Friday `2026-11-27`): Friday `13:00 ET` -> Monday `09:30 ET` (`68.5h`).
  - Three-day holiday weekend (e.g., Labor Day `2026-09-04` -> `2026-09-08`): Friday `16:00 ET` -> Tuesday `09:30 ET` (`89.5h`).

## 2. Zero-Lookahead Hourly OHLCV Alignment

CoinGecko Onchain hourly OHLCV candles `[ts, open, high, low, close, volume_usd]` represent activity during the 60-minute interval `[ts, ts + 3600)`.

When US equities open at `09:30 ET` (`14:30 UTC` EST / `13:30 UTC` EDT), the hourly bar starting at `14:00 UTC` (`13:00 UTC` EDT) includes the first 30 minutes of live Wall Street trading (`14:30–15:00 UTC`), creating an artificial arbitrage volume spike and lookahead leakage. Therefore:

- **Friday token close (`T_fri`)** uses the latest hourly candle satisfying `ts + 3600 <= closeUtcSec`.
- **Pre-open `N = 4h` VWAP (`V_4h`)** uses only hourly candles satisfying `ts >= closeUtcSec` and `ts + 3600 <= openUtcSec` within the last 4 completed hours (`10:00Z`–`14:00Z` ends in EST; `09:00Z`–`13:00Z` ends in EDT).

## 3. Friday-Basis Adjustment & Gap Formulas

Tokenized stocks often trade at a modest persistent premium or discount relative to NAV due to mint/redeem friction or borrow costs. We strip out Friday's closing basis so static peg deviations are never mistaken for weekend directional bets:

- **Friday Basis Ratio**: `B_fri = T_fri / S_fri`, where `S_fri` is Friday's regular US equity closing price.
- **Implied Monday Open**: `I_open = V_4h / B_fri`.
- **Implied Gap**: `G_imp = (I_open - S_fri) / S_fri = (V_4h / T_fri) - 1`.
- **Actual Gap**: `G_act = (S_mon_open - S_fri) / S_fri`, where `S_mon_open` is Monday's official opening print.

## 4. Benchmarks, Baselines & Statistical Guardrails

- **Direction Hit Rate**: Fraction of completed weekends where `sign(G_imp) == sign(G_act)` (when `G_act != 0`).
- **Model MAE**: `mean(|G_imp - G_act|)`.
- **Zero-Gap Baseline MAE**: `mean(|0 - G_act|) = mean(|G_act|)` — the error of naively predicting a `0%` Monday gap every weekend.
- **Baseline Edge**: `ZeroBaselineMAE - ModelMAE` (positive means Solana weekend pricing improves on zero-change prediction).
- **Minimum Sample Rule (`>= 4` weekends)**: Tokens with fewer than 4 completed weekends are explicitly tagged (`Low n (<4)`) and separated from qualified leaderboard rankings.
- **Liquidity Warnings**: Tokens with `< $200,000` pool liquidity OR `< $10,000` weekend DEX turnover display an explicit **Low Liquidity Warning**.

See [`UNIVERSE.md`](./UNIVERSE.md) for verified Solana pools and [`CHECKS.md`](./CHECKS.md) for 3 hand-verified real calculations.
