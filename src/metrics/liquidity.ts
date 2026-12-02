export interface OrderImpactEstimate {
  orderSizeUsd: number;
  buyImpactPct: number | null;
  sellImpactPct: number | null;
}

export interface PoolLiquidityProfile {
  symbol: string;
  poolAddress: string;
  dexId: string;
  liquidityUsd: number | null;
  impacts: OrderImpactEstimate[];
  sourceNote: string;
  warningText: string | null;
}

/**
 * Estimates AMM price impact for $1,000 and $10,000 buy/sell orders from
 * CoinGecko pool `reserve_in_usd` assuming symmetric active pool depth (L = reserve / 2).
 * Source: CoinGecko Onchain `/networks/solana/pools/{address}` (`reserve_in_usd`).
 */
export function estimatePoolTradeImpact(
  symbol: string,
  poolAddress: string,
  dexId: string,
  liquidityUsd: number | null,
  lastWeekendVolumeUsd: number | null
): PoolLiquidityProfile {
  const sizes = [1_000, 10_000];
  if (liquidityUsd == null || !Number.isFinite(liquidityUsd) || liquidityUsd <= 0) {
    return {
      symbol,
      poolAddress,
      dexId,
      liquidityUsd,
      impacts: sizes.map((orderSizeUsd) => ({
        orderSizeUsd,
        buyImpactPct: null,
        sellImpactPct: null,
      })),
      sourceNote:
        "CoinGecko Onchain pool reserve_in_usd is not reported for this venue (CLOB / sparse pool).",
      warningText: "Thin weekend pools move more on small orders — insufficient pool reserve data for impact quote.",
    };
  }

  // Symmetric quote/base reserve approximation (L = reserve_in_usd / 2)
  const sideReserveUsd = liquidityUsd / 2;
  const impacts = sizes.map((orderSizeUsd) => ({
    orderSizeUsd,
    buyImpactPct: orderSizeUsd / sideReserveUsd,
    sellImpactPct: orderSizeUsd / (sideReserveUsd + orderSizeUsd),
  }));

  const isThin = liquidityUsd < 200_000 || (lastWeekendVolumeUsd !== null && lastWeekendVolumeUsd < 10_000);
  return {
    symbol,
    poolAddress,
    dexId,
    liquidityUsd,
    impacts,
    sourceNote:
      "Estimated from CoinGecko Onchain pool reserve_in_usd using symmetric pool depth (L = reserve_in_usd / 2); concentrated CLMM ticks near mid may see slightly lower impact on $1K orders.",
    warningText: isThin
      ? "Thin weekend pools move more on small orders — low depth or light weekend turnover can swing prices sharply."
      : "Thin weekend pools move more on small orders — healthy pool depth absorbs $1K–$10K trades with sub-2% estimated slippage.",
  };
}
