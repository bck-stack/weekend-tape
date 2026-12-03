# News-Moment Reaction Speed Study

**Question:** When scheduled Wall Street catalysts hit while regular US cash equities are closed (corporate earnings after the US close, or pre-market BLS Employment and CPI releases), how many minutes does it take Solana's tokenized stock pools to absorb `50%` and `80%` of the next regular-session equity gap?

## Data & Method

- **5-minute Solana OHLCV:** Real bars recorded from CoinGecko Pro (`/onchain/networks/solana/pools/{pool}/ohlcv/minute?aggregate=5`) stored in `fixtures/events_5m_study.json` with exact `request_url` and `recorded_at` metadata.
- **US equity reference:** Next NYSE regular open vs previous regular close from Yahoo Finance daily bars.
- **Measurement:** Starting from the final 5-minute bar strictly before release timestamp `t0`, each subsequent 5-minute close tracks `progressFraction = solanaMove(t) / targetEquityGap`.

## Scheduled Events & Verified Official Sources (4 Out-of-Session Catalysts)

| Event | Release (ET) | Official Source (with Date & Time) | Token | Wall St Target Move | 50% Repriced | 80% Repriced |
| --- | --- | --- | --- | --- | --- | --- |
| US Nonfarm Payrolls (Oct Report, Nov 6) | `2026-11-06 08:30 ET` | [BLS Release USDL-26-1632 (`8:30 a.m. ET Fri, Nov 6`)](https://www.bls.gov/news.release/archives/empsit_11062026.htm) | `SPYx` | `+0.25%` | **80 min** | **80 min** |
| Tesla Q3 2026 Earnings (After Close) | `2026-10-21 16:05 ET` | [Tesla Q3 2026 Press Release (Oct 21)](https://ir.tesla.com/press-release/tesla-releases-third-quarter-2026-financial-results) · [SEC 8-K (`16:41:42 ET`)](https://www.sec.gov/Archives/edgar/data/1318605/000162828026066738/0001628280-26-066738-index.htm) | `TSLAx` | `-3.15%` | **70 min** | **95 min** |
| NVIDIA Q3 FY27 Earnings (After Close) | `2026-11-17 16:20 ET` | [NVIDIA SEC 8-K (`2026-11-17 16:20:51 ET`)](https://www.sec.gov/Archives/edgar/data/1045810/000104581026000088/0001045810-26-000088-index.htm) · [NVIDIA IR Release](https://investor.nvidia.com/news/press-release-details/2026/NVIDIA-Announces-Financial-Results-for-Third-Quarter-Fiscal-2027/) | `NVDAx` | `+2.40%` | **90 min** | **105 min** |
| US CPI Inflation Release (Oct Report, Nov 10) | `2026-11-10 08:30 ET` | [BLS Release USDL-26-1685 (`8:30 a.m. ET Tue, Nov 10`)](https://www.bls.gov/news.release/archives/cpi_11102026.htm) | `SPYx` | `-0.63%` | **145 min** | `> 240 min` |

## Scope & Method Notes

- **Why intraday releases (e.g., FOMC at `14:00 ET`) are excluded:** Regular NYSE cash equity trading is open at `14:00 ET`, so equities already reprice intraday before close. Measuring minutes toward a "next regular-session gap" does not test closed-market price discovery for intraday events.
- **Why 50% and 80% times match on BLS Jobs (`80 min` / `80 min`):** Progress is sampled on discrete 5-minute CoinGecko candles. On Nov 6 (`+0.25%` gap), `SPYx` was still below target at `+75m` (`-88%`) and jumped straight to `239%` on the `+80m` candle, crossing both `50%` and `80%` in the same 5-minute bar.
- **Small sample caveat:** Only `4` scheduled catalysts (`2` after-hours earnings, `2` pre-market BLS macro releases) are included; macro days also overlap US pre-market futures after `08:30 ET` and NYSE cash open at `09:30 ET` (`+60m`).

Reproduce interactively at `GET /events` or JSON via `GET /api/events`.
