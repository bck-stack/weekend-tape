# News-Moment Reaction Speed Study

**Question:** When scheduled Wall Street catalysts hit (corporate earnings after the US close, FOMC policy announcements, BLS Employment and CPI releases), how many minutes does it take Solana's tokenized stock pools to absorb `50%` and `80%` of the next regular-session equity gap?

## Data & Method

- **5-minute Solana OHLCV:** Real bars recorded from CoinGecko Pro (`/onchain/networks/solana/pools/{pool}/ohlcv/minute?aggregate=5`) stored in `fixtures/events_5m_study.json` with exact `request_url` and `recorded_at` metadata.
- **US equity reference:** Next NYSE regular open vs previous regular close from Yahoo Finance daily bars.
- **Measurement:** Starting from the final 5-minute bar strictly before release timestamp `t0`, each subsequent 5-minute close tracks `progressFraction = solanaMove(t) / targetEquityGap`.

## Scheduled Events & Sources

| Event | Release (ET) | Source | Token | Wall St Target Move | 50% Repriced | 80% Repriced |
| --- | --- | --- | --- | --- | --- | --- |
| Federal Reserve FOMC Decision | 2026-10-28 14:00 ET | [federalreserve.gov](https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm) | `SPYx` | `-0.11%` | **30 min** | **30 min** |
| US Nonfarm Payrolls (BLS Jobs) | 2026-11-06 08:30 ET | [bls.gov/empsit](https://www.bls.gov/bls/news-release/empsit.htm) | `SPYx` | `+0.25%` | **80 min** | **80 min** |
| Tesla Q3 2026 Earnings | 2026-10-21 16:05 ET | [ir.tesla.com](https://ir.tesla.com/) | `TSLAx` | `-3.15%` | **70 min** | **95 min** |
| NVIDIA Q3 2026 Earnings | 2026-11-17 16:20 ET | [investor.nvidia.com](https://investor.nvidia.com/) | `NVDAx` | `+2.40%` | **90 min** | **105 min** |
| US CPI Inflation Release | 2026-11-10 08:30 ET | [bls.gov/cpi](https://www.bls.gov/bls/news-release/cpi.htm) | `SPYx` | `-0.63%` | **145 min** | `> 240 min` |

Reproduce interactively at `GET /events` or JSON via `GET /api/events`.
