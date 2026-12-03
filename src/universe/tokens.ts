import type { CoinGeckoClient, PoolSnapshot } from "../coingecko/client.js";
import { captureError } from "../observability.js";

export type TokenIssuer = "xStocks" | "Ondo";
export type UniverseTier = "primary" | "issuer_comparison";

export interface StockTokenSpec {
  symbol: string;
  underlying: string;
  companyName: string;
  issuer: TokenIssuer;
  tier: UniverseTier;
  mint: string;
  poolAddress: string;
  poolName: string;
  dexId: string;
  observedLiquidityUsd: number | null;
  poolCreatedAt: string | null;
  earliestObservedOhlcvUtc: string;
  notes?: string;
}

export const TOKEN_UNIVERSE: readonly StockTokenSpec[] = [
  {
    symbol: "TSLAx",
    underlying: "TSLA",
    companyName: "Tesla, Inc.",
    issuer: "xStocks",
    tier: "primary",
    mint: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB",
    poolAddress: "8aDaBQkTrS6HVMjyc6EZebgdiaXhLYGriDWKWWp1NpFF",
    poolName: "TSLAx / USDC",
    dexId: "raydium-clmm",
    observedLiquidityUsd: 2209510,
    poolCreatedAt: "2026-02-11T11:43:11Z",
    earliestObservedOhlcvUtc: "2026-02-12T16:00:00.000Z",
  },
  {
    symbol: "NVDAx",
    underlying: "NVDA",
    companyName: "NVIDIA Corporation",
    issuer: "xStocks",
    tier: "primary",
    mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh",
    poolAddress: "49iMatQtoyabsYAQc8GafVq6aeBFVDxSRH44oiatyyw6",
    poolName: "NVDAx / USDC",
    dexId: "raydium-clmm",
    observedLiquidityUsd: 2539846,
    poolCreatedAt: "2026-05-01T00:00:33Z",
    earliestObservedOhlcvUtc: "2026-09-10T12:00:00.000Z",
  },
  {
    symbol: "SPYx",
    underlying: "SPY",
    companyName: "SPDR S&P 500 ETF Trust",
    issuer: "xStocks",
    tier: "primary",
    mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W",
    poolAddress: "6truu3rZuiB9rKQg4VYC3Dt3QwV7DgwGqXrYUcrvnDDE",
    poolName: "SPYx / USDC",
    dexId: "raydium-clmm",
    observedLiquidityUsd: 1960095,
    poolCreatedAt: "2026-02-11T11:14:22Z",
    earliestObservedOhlcvUtc: "2026-09-08T23:00:00.000Z",
  },
  {
    symbol: "CRCLx",
    underlying: "CRCL",
    companyName: "Circle Internet Group",
    issuer: "xStocks",
    tier: "primary",
    mint: "XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1",
    poolAddress: "GYqHjuDzTiw7i52Xv1qohDE6eJr6eSZpsrBVikGZyaFV",
    poolName: "CRCLx / USDC",
    dexId: "raydium-clmm",
    observedLiquidityUsd: 2312313,
    poolCreatedAt: "2026-02-11T12:03:53Z",
    earliestObservedOhlcvUtc: "2026-09-10T12:00:00.000Z",
  },
  {
    symbol: "GOOGLx",
    underlying: "GOOGL",
    companyName: "Alphabet Inc.",
    issuer: "xStocks",
    tier: "primary",
    mint: "XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN",
    poolAddress: "B8YAwjGYk6qidWzGBXMAxP7nYfG8g74EZ3Y4gFSsobRw",
    poolName: "GOOGLx / USDC",
    dexId: "raydium-clmm",
    observedLiquidityUsd: 1295234,
    poolCreatedAt: "2025-07-19T13:37:59Z",
    earliestObservedOhlcvUtc: "2026-09-09T09:00:00.000Z",
  },
  {
    symbol: "METAx",
    underlying: "META",
    companyName: "Meta Platforms, Inc.",
    issuer: "xStocks",
    tier: "primary",
    mint: "Xsa62P5mvPszXL1krVUnU5ar38bBSVcWAB6fmPCo5Zu",
    poolAddress: "3L7KbPVaAQA4UTecaGQYsm6UCq5F3sZM9zAYkxqYt63j",
    poolName: "METAx / USDC",
    dexId: "raydium-clmm",
    observedLiquidityUsd: 898488,
    poolCreatedAt: "2025-08-12T15:31:58Z",
    earliestObservedOhlcvUtc: "2026-09-08T03:00:00.000Z",
  },
  {
    symbol: "COINx",
    underlying: "COIN",
    companyName: "Coinbase Global, Inc.",
    issuer: "xStocks",
    tier: "primary",
    mint: "Xs7ZdzSHLU9ftNJsii5fCeJhoRWSC32SQGzGQtePxNu",
    poolAddress: "w7SGmPeXoMCsjvXqgsAmUn56uypyDsjAtsxeVkaiqxa",
    poolName: "COINx / USDC",
    dexId: "raydium-clmm",
    observedLiquidityUsd: 880621,
    poolCreatedAt: "2026-03-20T09:29:56Z",
    earliestObservedOhlcvUtc: "2026-10-07T02:00:00.000Z",
  },
  {
    symbol: "MSTRx",
    underlying: "MSTR",
    companyName: "Strategy (MicroStrategy)",
    issuer: "xStocks",
    tier: "primary",
    mint: "XsP7xzNPvEHS1m6qfanPUGjNmdnmsLKEoNAnHjdxxyZ",
    poolAddress: "2ngTuP7xA581dqX9uJkGRqxmKuehY3k4SDfPebeoRG2J",
    poolName: "MSTRx / SOL",
    dexId: "raydium-clmm",
    observedLiquidityUsd: 522112,
    poolCreatedAt: "2026-05-01T00:00:06Z",
    earliestObservedOhlcvUtc: "2026-09-08T22:00:00.000Z",
  },
  {
    symbol: "AAPLx",
    underlying: "AAPL",
    companyName: "Apple Inc.",
    issuer: "xStocks",
    tier: "primary",
    mint: "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp",
    poolAddress: "CKwJZwm7oj3nu4653N1EpDrqXbXAYXoPFiPeEnLouF8y",
    poolName: "AAPLx / USDC",
    dexId: "raydium-clmm",
    observedLiquidityUsd: 310239,
    poolCreatedAt: "2025-06-27T14:22:00Z",
    earliestObservedOhlcvUtc: "2026-09-07T07:00:00.000Z",
  },
  {
    symbol: "NVDAon",
    underlying: "NVDA",
    companyName: "NVIDIA Corporation",
    issuer: "Ondo",
    tier: "issuer_comparison",
    mint: "gEGtLTPNQ7jcg25zTetkbmF7teoDLcrfTnQfmn2ondo",
    poolAddress: "Hrxr1QebBryjbHkfpE2t8sBNRNe2hFcRfToaNmkLtEgT",
    poolName: "NVDAon / USDT",
    dexId: "manifest",
    observedLiquidityUsd: null,
    poolCreatedAt: "2026-02-02T07:33:05Z",
    earliestObservedOhlcvUtc: "2026-10-07T07:00:00.000Z",
    notes: "Manifest CLOB USDT pool (replaces stale zero-volume USDC quote); reserves unreported on CoinGecko.",
  },
  {
    symbol: "TSLAon",
    underlying: "TSLA",
    companyName: "Tesla, Inc.",
    issuer: "Ondo",
    tier: "issuer_comparison",
    mint: "KeGv7bsfR4MheC1CkmnAVceoApjrkvBhHYjWb67ondo",
    poolAddress: "7ffddRXsLfAzZ1UsLEm49yEmmvUu26FtbPBv6AWy9YZ2",
    poolName: "TSLAon / USDC",
    dexId: "meteora",
    observedLiquidityUsd: 765,
    poolCreatedAt: null,
    earliestObservedOhlcvUtc: "2026-10-18T10:00:00.000Z",
    notes: "Deepest USDC pool by reserve on CoinGecko ($765 reserve, $0 24h vol); flagged below $5K trust floor.",
  },
];

export const PRIMARY_TOKENS = TOKEN_UNIVERSE.filter((t) => t.tier === "primary");
export const COMPARISON_TOKENS = TOKEN_UNIVERSE.filter((t) => t.tier === "issuer_comparison");

export function getTokenBySymbol(symbol: string): StockTokenSpec | undefined {
  const lower = symbol.trim().toLowerCase();
  return TOKEN_UNIVERSE.find((t) => t.symbol.toLowerCase() === lower);
}

export function getTokensForUnderlying(underlying: string): StockTokenSpec[] {
  const upper = underlying.trim().toUpperCase();
  return TOKEN_UNIVERSE.filter((t) => t.underlying === upper);
}

export function getIssuerComparisonPairs(): Array<{
  underlying: string;
  xstocks: StockTokenSpec;
  ondo: StockTokenSpec;
}> {
  const pairs: Array<{ underlying: string; xstocks: StockTokenSpec; ondo: StockTokenSpec }> = [];
  for (const ondo of COMPARISON_TOKENS) {
    const xstocks = PRIMARY_TOKENS.find((t) => t.underlying === ondo.underlying);
    if (xstocks) {
      pairs.push({ underlying: ondo.underlying, xstocks, ondo });
    }
  }
  return pairs;
}

export interface LiveUniverseEntry {
  spec: StockTokenSpec;
  livePool: PoolSnapshot | null;
  error?: string;
}

export async function fetchLiveUniverseSnapshots(
  client: CoinGeckoClient,
  tokens: readonly StockTokenSpec[] = TOKEN_UNIVERSE
): Promise<LiveUniverseEntry[]> {
  const out: LiveUniverseEntry[] = [];
  for (const spec of tokens) {
    try {
      const livePool = await client.getPoolInfo(spec.poolAddress);
      out.push({ spec, livePool });
    } catch (err) {
      captureError(err, "universe/tokens.ts:224", "warning");
      out.push({
        spec,
        livePool: null,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return out;
}
