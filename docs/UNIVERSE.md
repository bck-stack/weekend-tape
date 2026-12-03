# Solana Tokenized Stock Universe

Every token, mint address, primary Solana pool address, liquidity figure, and earliest available hourly OHLCV timestamp below was verified directly via the CoinGecko Pro Onchain API (`/api/v3/onchain/search/pools` and `/api/v3/onchain/networks/solana/pools/{pool}/ohlcv/hour`) on **2026-12-02**.

## Primary Track (xStocks on Raydium CLMM)

| Token | Underlying | Issuer | Mint (Solana) | Main Pool | Pool Pair / DEX | Observed Liquidity (USD) | Earliest Observed Hourly OHLCV (UTC) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `NVDAx` | `NVDA` | xStocks | `Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh` | `49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6` | `NVDAx / USDC` (`raydium-clmm`) | \$2,539,846 | `2026-09-10T12:00:00Z` |
| `CRCLx` | `CRCL` | xStocks | `XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1` | `GYqHjuDzTiw7i52Xv1qohDE6eJr6eSZpsrBVikGZyaFV` | `CRCLx / USDC` (`raydium-clmm`) | \$2,312,313 | `2026-09-10T12:00:00Z` |
| `TSLAx` | `TSLA` | xStocks | `XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB` | `8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF` | `TSLAx / USDC` (`raydium-clmm`) | \$2,209,510 | `2026-02-12T16:00:00Z` |
| `SPYx` | `SPY` | xStocks | `XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W` | `6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE` | `SPYx / USDC` (`raydium-clmm`) | \$1,960,095 | `2026-09-08T23:00:00Z` |
| `GOOGLx` | `GOOGL` | xStocks | `XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN` | `B8YAwjGYk6qidWzGBXMAxP7nYfG8g74EZ3Y4gFSsobRw` | `GOOGLx / USDC` (`raydium-clmm`) | \$1,295,234 | `2026-09-09T09:00:00Z` |
| `METAx` | `META` | xStocks | `Xsa62P5mvPszXL1krVUnU5ar38bBSVcWAB6fmPCo5Zu` | `3L7KbPVaAQA4UTecaGQYsm6UCq5F3sZM9zAYkxqYt63j` | `METAx / USDC` (`raydium-clmm`) | \$898,488 | `2026-09-08T03:00:00Z` |
| `COINx` | `COIN` | xStocks | `Xs7ZdzSHLU9ftNJsii5fCeJhoRWSC32SQGzGQtePxNu` | `w7SGmPeXoMCsjvXqgsAmUn56uypyDsjAtsxeVkaiqxa` | `COINx / USDC` (`raydium-clmm`) | \$880,621 | `2026-10-07T02:00:00Z` |
| `MSTRx` | `MSTR` | xStocks | `XsP7xzNPvEHS1m6qfanPUGjNmdnmsLKEoNAnHjdxxyZ` | `2ngTuP7xA581dqX9uJkGRqxmKuehY3k4SDfPebeoRG2J` | `MSTRx / SOL` (`raydium-clmm`) | \$522,112 | `2026-09-08T22:00:00Z` |
| `AAPLx` | `AAPL` | xStocks | `XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp` | `CKwJZwm7oj3nu4653N1EpDrqXbXAYXoPFiPeEnLouF8y` | `AAPLx / USDC` (`raydium-clmm`) | \$310,239 | `2026-09-07T07:00:00Z` |

*Note on history depth: `TSLAx` was paged all the way back to `2026-02-12T16:00:00Z` (5,000+ hourly bars across 41 weekends); other primary symbols show the 2,000-hour two-page check depth (`2026-09-07`–`2026-10-07`) and support further backward pagination in the backfill pipeline.*

## Issuer Comparison Track (Ondo on Solana)

Two Ondo tokenized stock pools on Solana are tracked alongside `NVDAx` and `TSLAx` selecting the deepest CoinGecko stablecoin pair (`USDC`/`USDT`) per mint. Pools with unreported reserves or reserves below `$5,000` (and any basis beyond `±20%`) are flagged as `"No reliable pool price"`:

| Token | Underlying | Issuer | Mint (Solana) | Main Pool | Pool Pair / DEX | Observed Liquidity (USD) | Earliest Observed Hourly OHLCV (UTC) | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `NVDAon` | `NVDA` | Ondo | `gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo` | `Hrxr1QebBryjbHkfpE2t8sBNRNe2hFcRfToaNmkLtEgT` | `NVDAon / USDT` (`manifest`) | N/A (`null` reported by DEX) | `2026-10-07T07:00:00Z` | Most active stablecoin pair; reserves unreported (flagged unreliable) |
| `TSLAon` | `TSLA` | Ondo | `KeGv7bsfR4MheC1CkmnAVceoApjrkvBhHYjWb67ondo` | `7ffddRXsLfAzZ1UsLEm49yEmmvUu26FtbPBv6AWy9YZ2` | `TSLAon / USDC` (`meteora`) | \$765 | `2026-10-18T10:00:00Z` | Deepest USDC reserve on CoinGecko; below `$5,000` floor (flagged unreliable) |

## Excluded Candidates During Discovery

- `bTSLA` query on Solana matched `5Pump / SOL` (`BTSLaMJL3CUVvds6HR1MDjcQm4dgCECPmHqCdPXYnr48`, \$0 liquidity, 1 candle) — an unrelated meme pool, not a Backed Finance bToken (`bCSPX`/`bTSLA` ERC-20 equity wrappers are primarily EVM-native rather than active Solana pools). Excluded cleanly to preserve data integrity.
