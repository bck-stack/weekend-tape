# Hand-Verified Weekend Gap Calculations

Three real weekends from recorded CoinGecko Pro (`TSLAx` / USDC Raydium CLMM pool `8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF`, fixture [`tslax_ohlcv_1000h.json`](../fixtures/tslax_ohlcv_1000h.json)) and Yahoo Finance (`TSLA`, fixture [`stock_tsla_yahoo.json`](../fixtures/stock_tsla_yahoo.json)) are verified by hand below.

## Formulas Used

All hourly CoinGecko OHLCV bars cover `[ts, ts + 3600)` UTC. To guarantee **zero lookahead leakage** past US equity market open (`09:30 ET`, i.e., `14:30 UTC` in EST):

1. **Friday Token Close (`T_fri`)**: Close of the last completed 1-hour bar whose end (`ts + 3600`) is at or before US market close (`21:00 UTC` standard, `18:00 UTC` early close).
2. **Friday Basis / Premium (`P_fri`)**: `(T_fri - S_fri) / S_fri`.
3. **Pre-Open 4h VWAP (`V_4h`)**: Volume-weighted average of hourly `close` prices over the 4 completed hourly bars whose end falls in `[T_open - 4h, T_open]`, i.e., ending `11:00`, `12:00`, `13:00`, `14:00 UTC` (completing 30 minutes before the `14:30 UTC` bell). Note that the `14:00–15:00 UTC` bar overlaps post-open trading (`14:30–15:00 UTC`) and is **strictly excluded**.
4. **Premium-Adjusted Implied Open (`I_open`)**: `V_4h / (T_fri / S_fri)` -> Equivalently, **Implied Gap (`G_imp`)** `= (I_open - S_fri) / S_fri = (V_4h / T_fri) - 1`.
5. **Actual Gap (`G_act`)**: `(S_mon_open - S_fri) / S_fri`.
6. **Baseline Comparison**: Model Error `|G_imp - G_act|` vs **Zero-Gap Baseline Error** `|0 - G_act| = |G_act|`.

---

## Check 1: `2026-11-06` (Fri 16:00 ET) -> `2026-11-09` (Mon 09:30 ET)

- **US Equity Reference (`TSLA`)**: Friday close `S_fri = 358.2200`, Monday open `S_mon_open = 360.2500`
- **Friday Token Bar (`2026-11-06T20:00Z`–`21:00Z`)**: `T_fri = 357.7597` (`P_fri = -0.1285%`)
- **Pre-Open 4h Hourly Bars (`10:00Z`, `11:00Z`, `12:00Z`, `13:00Z` starts on `2026-11-09`)**:
  - `10:00Z`: close `358.9410`, volume `\$45,589.11`
  - `11:00Z`: close `360.3636`, volume `\$57,151.75`
  - `12:00Z`: close `363.6794`, volume `\$66,177.04`
  - `13:00Z`: close `359.2467`, volume `\$49,705.61`
- **4h VWAP**: `(358.9410*45589.11 + 360.3636*57151.75 + 363.6794*66177.04 + 359.2467*49705.61) / 218623.51 = 360.8167`
- **Implied Gap (`G_imp`)**: `(360.8167 / 357.7597) - 1 = +0.8545%` (Implied Open `\$361.28`)
- **Actual Gap (`G_act`)**: `(360.2500 - 358.2200) / 358.2200 = +0.5667%`
- **Direction Hit**: `true` (+ / +) · **Model Error**: `0.2878%` vs **Zero-Gap Baseline**: `0.5667%` (Beats Zero Baseline: `true`)

---

## Check 2: `2026-11-13` (Fri 16:00 ET) -> `2026-11-16` (Mon 09:30 ET)

- **US Equity Reference (`TSLA`)**: Friday close `S_fri = 390.2200`, Monday open `S_mon_open = 387.0000`
- **Friday Token Bar (`2026-11-13T20:00Z`–`21:00Z`)**: `T_fri = 389.2473` (`P_fri = -0.2493%`)
- **Pre-Open 4h Hourly Bars (`10:00Z`, `11:00Z`, `12:00Z`, `13:00Z` starts on `2026-11-16`)**:
  - `10:00Z`: close `386.9555`, volume `\$30,693.89`
  - `11:00Z`: close `386.5360`, volume `\$16,398.78`
  - `12:00Z`: close `386.9506`, volume `\$42,989.93`
  - `13:00Z`: close `386.6531`, volume `\$15,550.96`
- **4h VWAP**: `= 386.8439`
- **Implied Gap (`G_imp`)**: `(386.8439 / 389.2473) - 1 = -0.6174%` (Implied Open `\$387.81`)
- **Actual Gap (`G_act`)**: `(387.0000 - 390.2200) / 390.2200 = -0.8252%`
- **Direction Hit**: `true` (- / -) · **Model Error**: `0.2077%` vs **Zero-Gap Baseline**: `0.8252%` (Beats Zero Baseline: `true`)

---

## Check 3: `2026-11-27` (Fri 13:00 ET Early Close) -> `2026-11-30` (Mon 09:30 ET)

- **Calendar Rule**: Day after Thanksgiving closes early at `13:00 ET` (`18:00 UTC`), giving a `68.5h` weekend window instead of `65.5h`.
- **US Equity Reference (`TSLA`)**: Friday early close `S_fri = 400.0000`, Monday open `S_mon_open = 415.0200`
- **Friday Token Bar (`2026-11-27T17:00Z`–`18:00Z`)**: `T_fri = 398.4249` (`P_fri = -0.3938%`)
- **Pre-Open 4h Hourly Bars (`10:00Z`, `11:00Z`, `12:00Z`, `13:00Z` starts on `2026-11-30`)**:
  - `10:00Z`: close `407.8680`, volume `\$44,274.10`
  - `11:00Z`: close `408.9677`, volume `\$22,780.58`
  - `12:00Z`: close `416.5583`, volume `\$100,105.71`
  - `13:00Z`: close `414.2796`, volume `\$127,865.30`
- **4h VWAP**: `= 413.6805`
- **Implied Gap (`G_imp`)**: `(413.6805 / 398.4249) - 1 = +3.8290%` (Implied Open `\$415.32`)
- **Actual Gap (`G_act`)**: `(415.0200 - 400.0000) / 400.0000 = +3.7550%`
- **Direction Hit**: `true` (+ / +) · **Model Error**: `0.0740%` (7.4 bps) vs **Zero-Gap Baseline**: `3.7550%` (Beats Zero Baseline: `true`)
