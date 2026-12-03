import { formatUtcMsToEtDate } from "./calendar.js";
import { captureError } from "../observability.js";

export interface EquityDailyBar {
  symbol: string;
  dateEt: string;
  timestampSec: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface YahooClientOptions {
  fetchFn?: typeof fetch;
  userAgent?: string;
}

interface YahooChartPayload {
  chart?: {
    result?: Array<{
      meta?: { symbol?: string };
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
    error?: { code?: string; description?: string } | null;
  };
}

export class YahooFinanceClient {
  private readonly fetchFn: typeof fetch;
  private readonly userAgent: string;

  constructor(options: YahooClientOptions = {}) {
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.userAgent = options.userAgent ?? "Mozilla/5.0 (compatible; WeekendTape/1.0)";
  }

  async getDailyHistory(symbol: string, range: "3mo" | "6mo" | "1y" | "2y" = "1y"): Promise<EquityDailyBar[]> {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
      symbol
    )}?range=${range}&interval=1d`;

    let lastError: unknown;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const res = await this.fetchFn(url, {
          headers: {
            accept: "application/json",
            "user-agent": this.userAgent,
          },
        });
        if (res.status === 429 || res.status >= 500) {
          lastError = new Error(`Yahoo Finance HTTP ${res.status} for ${symbol}`);
          await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
          continue;
        }
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          throw new Error(`Yahoo Finance HTTP ${res.status} for ${symbol}: ${text.slice(0, 160)}`);
        }
        const json = (await res.json()) as YahooChartPayload;
        return parseYahooChartResponse(symbol, json);
      } catch (err) {
        captureError(err, "market/yahoo.ts:72", "warning");
        lastError = err;
        if (attempt === 2) break;
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }
}

export function parseYahooChartResponse(symbol: string, payload: YahooChartPayload): EquityDailyBar[] {
  if (payload.chart?.error) {
    throw new Error(
      `Yahoo Finance error for ${symbol}: ${payload.chart.error.code ?? "unknown"} ${payload.chart.error.description ?? ""}`
    );
  }
  const res = payload.chart?.result?.[0];
  if (!res) return [];

  const timestamps = res.timestamp ?? [];
  const quote = res.indicators?.quote?.[0];
  if (!quote) return [];

  const byDate = new Map<string, EquityDailyBar>();
  for (let i = 0; i < timestamps.length; i += 1) {
    const ts = Number(timestamps[i]);
    const open = quote.open?.[i];
    const high = quote.high?.[i];
    const low = quote.low?.[i];
    const close = quote.close?.[i];
    const volume = quote.volume?.[i] ?? 0;

    if (
      !Number.isFinite(ts) ||
      open == null ||
      close == null ||
      !Number.isFinite(open) ||
      !Number.isFinite(close) ||
      open <= 0 ||
      close <= 0
    ) {
      continue;
    }

    const dateEt = formatUtcMsToEtDate(ts * 1000);
    byDate.set(dateEt, {
      symbol: symbol.toUpperCase(),
      dateEt,
      timestampSec: Math.floor(ts),
      open,
      high: high != null && Number.isFinite(high) ? high : Math.max(open, close),
      low: low != null && Number.isFinite(low) ? low : Math.min(open, close),
      close,
      volume: volume != null && Number.isFinite(volume) ? Math.max(0, volume) : 0,
    });
  }

  return [...byDate.values()].sort((a, b) => a.dateEt.localeCompare(b.dateEt));
}
