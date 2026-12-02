# Hand-Verified Weekend Gap Calculations

Three real weekends from recorded CoinGecko Pro (`TSLAx` / USDC Raydium CLMM pool `8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF`, fixture [`tslax_ohlcv_1000h.json`](../fixtures/tslax_ohlcv_1000h.json)) and Yahoo Finance (`TSLA`, fixture [`stock_tsla_yahoo.json`](../fixtures/stock_tsla_yahoo.json)) are verified by hand below.

## Formulas Used

All hourly CoinGecko OHLCV bars cover `[ts, ts + 3600)` UTC. To guarantee **zero lookahead leakage** past a chosen checkpoint cutoff `T_cut`:

1. **Friday Token Close (`T_fri`)**: Close of the last completed 1-hour bar whose end (`ts + 3600`) is at or before US market close (`21:00 UTC` regular EST, `18:00 UTC` early close).
2. **Checkpoint `N = 4h` Average (`V_4h`)**: Volume-weighted average of hourly `close` prices over completed hourly bars whose end (`ts + 3600`) falls in `[max(T_fri_close, T_cut - 4h), T_cut]`.
3. **Friday Basis Removal & Implied Gap (`G_imp`)**: `(V_4h / T_fri) - 1` (multiplicatively removing Friday's closing token-to-equity premium).
4. **Actual Gap (`G_act`)**: `(S_mon_open - S_fri) / S_fri`.
5. **Baseline Comparison**: Solana average miss `|G_imp - G_act|` vs **"No Change" Guess Miss** `|0 - G_act| = |G_act|`.

---

## Check 1 (Open Checkpoint): `2026-11-06` -> `2026-11-09`

- **US Equity Reference (`TSLA`)**: Friday close `358.2200`, Monday open `360.2500` (`G_act = +0.5667%`)
- **Friday Token Bar (`2026-11-06T20:00Z`–`21:00Z`)**: `T_fri = 357.7597` (`P_fri = -0.1285%`)
- **Pre-Open 4h Bars (`10:00Z`, `11:00Z`, `12:00Z`, `13:00Z` starts)**: `V_4h = 360.8167`
- **Implied Gap**: `(360.8167 / 357.7597) - 1 = +0.8545%`
- **Direction Right**: `true` (+ / +) · **Solana Miss**: `0.2878%` vs **"No Change" Miss**: `0.5667%`

---

## Check 2 (Open Checkpoint): `2026-11-13` -> `2026-11-16`

- **US Equity Reference (`TSLA`)**: Friday close `390.2200`, Monday open `387.0000` (`G_act = -0.8252%`)
- **Friday Token Bar (`2026-11-13T20:00Z`–`21:00Z`)**: `T_fri = 389.2473` (`P_fri = -0.2493%`)
- **Pre-Open 4h Bars (`10:00Z`, `11:00Z`, `12:00Z`, `13:00Z` starts)**: `V_4h = 386.8439`
- **Implied Gap**: `(386.8439 / 389.2473) - 1 = -0.6174%`
- **Direction Right**: `true` (- / -) · **Solana Miss**: `0.2077%` vs **"No Change" Miss**: `0.8252%`

---

## Check 3 (All Four Checkpoints): `2026-11-27` (13:00 ET Early Close) -> `2026-11-30`

- **US Equity Reference (`TSLA`)**: Friday 13:00 ET close `S_fri = 400.0000`, Monday 09:30 ET open `S_mon_open = 415.0200` (`G_act = +3.7550%`)
- **Friday Token Bar (`2026-11-27T17:00Z`–`18:00Z`)**: `T_fri = 398.4249` (`P_fri = -0.3938%`)

| Checkpoint | Cutoff (UTC) | Completed Bars Used (UTC starts) | 4h VWAP | Solana Implied Gap | Actual Gap | Miss | Direction Right? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Fri 20:00 ET** *(after-hours over, +4h)* | `2026-11-27T22:00Z` | `18:00, 19:00, 20:00, 21:00` | `398.3687` | `-0.0141%` | `+3.7550%` | `3.7691%` | `false` |
| **Sun 18:00 ET** *(before CME futures reopen)* | `2026-11-29T23:00Z` | `18:00, 19:00, 20:00, 21:00, 22:00` | `402.8060` | `+1.0996%` | `+3.7550%` | `2.6554%` | `true` |
| **Mon 04:00 ET** *(before US pre-market)* | `2026-11-30T09:00Z` | `04:00, 05:00, 06:00, 07:00, 08:00` | `408.9070` | `+2.6309%` | `+3.7550%` | `1.1241%` | `true` |
| **Mon 09:30 ET** *(US regular open bell)* | `2026-11-30T14:30Z` | `10:00, 11:00, 12:00, 13:00` | `413.6805` | `+3.8290%` | `+3.7550%` | `0.0740%` | `true` |

This single weekend shows the exact price-discovery ladder: TSLAx was flat right after Friday's early close (`-0.01%`), turned clearly bullish before futures reopened Sunday evening (`+1.10%`), captured 70% of the rally before US pre-market even started at `04:00 ET` (`+2.63%`), and converged tightly on the actual Monday open (`+3.83%` vs `+3.76%`).
