import { captureError } from "../observability.js";
export type CoinGeckoMode = "pro" | "x402" | "public";

export const USDC_SOLANA_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const USDT_SOLANA_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
const STABLECOIN_MINTS = new Set([USDC_SOLANA_MINT, USDT_SOLANA_MINT]);

export interface PoolSnapshot {
  address: string;
  name: string;
  dexId: string;
  baseMint: string;
  quoteMint: string;
  priceUsd: number;
  reserveInUsd: number | null;
  volume24hUsd: number | null;
  poolCreatedAt: string | null;
  fetchedAt: string;
}

export interface OhlcvCandle {
  timestampSec: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volumeUsd: number;
}

export interface CoinGeckoClientOptions {
  mode?: CoinGeckoMode;
  apiKey?: string;
  fetchFn?: typeof fetch;
  minIntervalMs?: number;
}

interface RawPoolResource {
  attributes?: {
    address?: string;
    name?: string;
    pool_name?: string;
    base_token_price_usd?: string | null;
    reserve_in_usd?: string | null;
    pool_created_at?: string | null;
    volume_usd?: { h24?: string | null };
  };
  relationships?: {
    base_token?: { data?: { id?: string } };
    quote_token?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
}

function stripNetworkPrefix(id: string | undefined): string {
  if (!id) return "";
  const idx = id.indexOf("_");
  return idx >= 0 ? id.slice(idx + 1) : id;
}

function parseFinite(val: string | number | null | undefined): number | null {
  if (val === null || val === undefined || val === "") return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function mapRawPool(item: RawPoolResource, nowIso: string, fallbackId = ""): PoolSnapshot {
  const attr = item.attributes!;
  const address = attr.address || stripNetworkPrefix((item as { id?: string }).id) || fallbackId;
  return {
    address,
    name: attr.pool_name ?? attr.name ?? address,
    dexId: item.relationships?.dex?.data?.id ?? "unknown",
    baseMint: stripNetworkPrefix(item.relationships?.base_token?.data?.id),
    quoteMint: stripNetworkPrefix(item.relationships?.quote_token?.data?.id),
    priceUsd: parseFinite(attr.base_token_price_usd) ?? 0,
    reserveInUsd: parseFinite(attr.reserve_in_usd),
    volume24hUsd: parseFinite(attr.volume_usd?.h24),
    poolCreatedAt: attr.pool_created_at ?? null,
    fetchedAt: nowIso,
  };
}

export function parseTokenPoolsResponse(
  payload: { data?: RawPoolResource[] },
  nowIso = new Date().toISOString()
): PoolSnapshot[] {
  return (payload.data ?? [])
    .filter((item) => Boolean(item.attributes?.address || (item as { id?: string }).id))
    .map((item) => mapRawPool(item, nowIso));
}

/** Picks the deepest Solana USDC/USDT pool by reserve (tie-breaking by 24h volume). */
export function selectDeepestStablecoinPool(
  pools: readonly PoolSnapshot[],
  tokenMint: string
): PoolSnapshot | null {
  const candidates = pools.filter(
    (p) => p.baseMint === tokenMint && STABLECOIN_MINTS.has(p.quoteMint) && p.priceUsd > 0
  );
  if (candidates.length === 0) return null;
  return [...candidates].sort((a, b) => {
    const resA = a.reserveInUsd ?? -1;
    const resB = b.reserveInUsd ?? -1;
    if (resA !== resB) return resB - resA;
    return (b.volume24hUsd ?? -1) - (a.volume24hUsd ?? -1);
  })[0];
}

export class CoinGeckoClient {
  private readonly mode: CoinGeckoMode;
  private readonly apiKey: string;
  private readonly fetchFn: typeof fetch;
  private readonly minIntervalMs: number;
  private lastRequestAt = 0;

  constructor(options: CoinGeckoClientOptions = {}) {
    this.mode = options.mode ?? "pro";
    this.apiKey = options.apiKey ?? "";
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.minIntervalMs = options.minIntervalMs ?? 120;
  }

  private getBaseUrl(): string {
    if (this.mode === "pro" && this.apiKey) {
      return "https://pro-api.coingecko.com/api/v3";
    }
    if (this.mode === "x402") {
      return "https://pro-api.coingecko.com/api/v3/x402";
    }
    return "https://api.coingecko.com/api/v3";
  }

  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (this.mode === "pro" && this.apiKey) {
      headers["x-cg-pro-api-key"] = this.apiKey;
    }
    return headers;
  }

  private async requestJson<T>(path: string, attempts = 3): Promise<T> {
    const url = `${this.getBaseUrl()}${path}`;
    let lastError: unknown;

    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const waitMs = this.lastRequestAt + this.minIntervalMs - Date.now();
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }
      this.lastRequestAt = Date.now();

      try {
        const res = await this.fetchFn(url, { headers: this.buildHeaders() });
        if (res.status === 429 || res.status >= 500) {
          lastError = new Error(`CoinGecko HTTP ${res.status} for ${path}`);
          await new Promise((r) => setTimeout(r, 350 * (attempt + 1)));
          continue;
        }
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          throw new Error(`CoinGecko HTTP ${res.status} for ${path}: ${text.slice(0, 200)}`);
        }
        return (await res.json()) as T;
      } catch (err) {
        captureError(err, "coingecko/client.ts:163", "warning");
        lastError = err;
        if (attempt === attempts - 1) break;
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  async getPoolInfo(poolAddress: string, network = "solana"): Promise<PoolSnapshot> {
    const payload = await this.requestJson<{ data?: RawPoolResource }>(
      `/onchain/networks/${network}/pools/${poolAddress}`
    );
    const data = payload.data;
    const address = data?.attributes?.address;
    if (!data?.attributes || !address) {
      throw new Error(`Missing pool data for ${poolAddress}`);
    }
    return mapRawPool(data, new Date().toISOString(), poolAddress);
  }

  async getTokenPools(tokenMint: string, network = "solana"): Promise<PoolSnapshot[]> {
    const payload = await this.requestJson<{ data?: RawPoolResource[] }>(
      `/onchain/networks/${network}/tokens/${tokenMint}/pools`
    );
    return parseTokenPoolsResponse(payload);
  }

  async searchSolanaPools(query: string): Promise<PoolSnapshot[]> {
    const payload = await this.requestJson<{ data?: RawPoolResource[] }>(
      `/onchain/search/pools?query=${encodeURIComponent(query)}&network=solana&page=1`
    );
    const list = payload.data ?? [];
    const now = new Date().toISOString();
    return list.filter((item) => Boolean(item.attributes?.address)).map((item) => mapRawPool(item, now));
  }

  async getPoolOhlcvHours(
    poolAddress: string,
    options: { limit?: number; beforeTimestampSec?: number; aggregate?: number; network?: string } = {}
  ): Promise<OhlcvCandle[]> {
    const limit = Math.min(1000, Math.max(1, options.limit ?? 1000));
    const aggregate = options.aggregate ?? 1;
    const network = options.network ?? "solana";
    const qs = new URLSearchParams({
      aggregate: String(aggregate),
      limit: String(limit),
    });
    if (options.beforeTimestampSec !== undefined) {
      qs.set("before_timestamp", String(Math.floor(options.beforeTimestampSec)));
    }
    const payload = await this.requestJson<{
      data?: { attributes?: { ohlcv_list?: number[][] } };
    }>(`/onchain/networks/${network}/pools/${poolAddress}/ohlcv/hour?${qs.toString()}`);

    const rawList = payload.data?.attributes?.ohlcv_list ?? [];
    return parseOhlcvList(rawList);
  }

  async getPoolOhlcvHistory(
    poolAddress: string,
    sinceSec: number,
    maxPages = 8
  ): Promise<OhlcvCandle[]> {
    const byTs = new Map<number, OhlcvCandle>();
    let beforeTs: number | undefined;

    for (let page = 0; page < maxPages; page += 1) {
      const candles = await this.getPoolOhlcvHours(poolAddress, {
        limit: 1000,
        beforeTimestampSec: beforeTs,
      });
      if (candles.length === 0) break;

      let oldestTs = candles[0].timestampSec;
      for (const c of candles) {
        byTs.set(c.timestampSec, c);
        if (c.timestampSec < oldestTs) oldestTs = c.timestampSec;
      }
      if (oldestTs <= sinceSec || candles.length < 1000) break;
      beforeTs = oldestTs;
    }

    return [...byTs.values()]
      .filter((c) => c.timestampSec >= sinceSec)
      .sort((a, b) => a.timestampSec - b.timestampSec);
  }
}

export function parseOhlcvList(rawList: number[][]): OhlcvCandle[] {
  const seen = new Map<number, OhlcvCandle>();
  for (const row of rawList) {
    if (!Array.isArray(row) || row.length < 6) continue;
    const [ts, o, h, l, c, v] = row.map(Number);
    if (![ts, o, h, l, c, v].every(Number.isFinite) || ts <= 0) continue;
    seen.set(ts, {
      timestampSec: Math.floor(ts),
      open: o,
      high: h,
      low: l,
      close: c,
      volumeUsd: Math.max(0, v),
    });
  }
  return [...seen.values()].sort((a, b) => a.timestampSec - b.timestampSec);
}
