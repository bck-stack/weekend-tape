import { CoinGeckoClient, type CoinGeckoMode } from "./coingecko/client.js";
import { YahooFinanceClient } from "./market/yahoo.js";
import { DEFAULT_PREOPEN_HOURS, summarizeTokenAccuracy } from "./metrics/engine.js";
import { createTapeStore } from "./storage/tapeStore.js";
import { buildLiveTapeSnapshot, syncUniverseHistory } from "./sync/backfill.js";
import { getTokenBySymbol, TOKEN_UNIVERSE } from "./universe/tokens.js";

export interface Env {
  TAPE_DB?: D1Database;
  COINGECKO_API_KEY?: string;
  COINGECKO_API_MODE?: string;
  STOCK_DATA_PROVIDER?: string;
  WEEKEND_WINDOW_HOURS?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL?: string;
}

export function buildClients(env: Env): {
  coingecko: CoinGeckoClient;
  yahoo: YahooFinanceClient;
  preOpenHours: number;
} {
  const mode = (env.COINGECKO_API_MODE as CoinGeckoMode) || (env.COINGECKO_API_KEY ? "pro" : "public");
  const preOpenHours = Number(env.WEEKEND_WINDOW_HOURS || DEFAULT_PREOPEN_HOURS) || DEFAULT_PREOPEN_HOURS;
  return {
    coingecko: new CoinGeckoClient({ mode, apiKey: env.COINGECKO_API_KEY }),
    yahoo: new YahooFinanceClient(),
    preOpenHours,
  };
}

export async function runScheduledSync(env: Env, full = false) {
  const store = createTapeStore(env.TAPE_DB);
  const { coingecko, yahoo, preOpenHours } = buildClients(env);
  return syncUniverseHistory({
    store,
    coingecko,
    yahoo,
    full,
    preOpenHours,
  });
}

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const store = createTapeStore(env.TAPE_DB);

  if (url.pathname === "/api/health") {
    const runs = await store.listSyncRuns(1);
    const tokens = await store.listTokens();
    return Response.json({
      ok: true,
      service: "weekend-tape",
      mode: env.COINGECKO_API_MODE || (env.COINGECKO_API_KEY ? "pro" : "public"),
      tokensTracked: tokens.length || TOKEN_UNIVERSE.length,
      lastSync: runs[0] ?? null,
    });
  }

  if (url.pathname === "/api/sync" && request.method === "POST") {
    const full = url.searchParams.get("full") === "1";
    const run = await runScheduledSync(env, full);
    return Response.json({ ok: true, run });
  }

  if (url.pathname === "/api/live") {
    const live = await buildLiveTapeSnapshot(store);
    return Response.json(live);
  }

  if (url.pathname === "/api/leaderboard") {
    const storedTokens = await store.listTokens();
    const tokenMap = new Map(storedTokens.map((t) => [t.symbol, t]));
    const allGaps = await store.listWeekendGaps();
    const summaries = TOKEN_UNIVERSE.map((spec) => {
      const obs = allGaps.filter((g) => g.symbol === spec.symbol);
      const liq = tokenMap.get(spec.symbol)?.liquidityUsd ?? spec.observedLiquidityUsd;
      return {
        ...summarizeTokenAccuracy(obs, {
          symbol: spec.symbol,
          underlying: spec.underlying,
          issuer: spec.issuer,
          latestLiquidityUsd: liq,
        }),
        tier: spec.tier,
        poolAddress: spec.poolAddress,
      };
    });
    return Response.json({ ok: true, summaries });
  }

  if (url.pathname === "/api/gaps") {
    const symbol = url.searchParams.get("symbol") ?? undefined;
    const underlying = url.searchParams.get("underlying") ?? undefined;
    const gaps = await store.listWeekendGaps({ symbol, underlying });
    return Response.json({ ok: true, count: gaps.length, gaps });
  }

  if (url.pathname.startsWith("/api/gaps/")) {
    const sym = decodeURIComponent(url.pathname.slice("/api/gaps/".length));
    const spec = getTokenBySymbol(sym);
    if (!spec) {
      return Response.json({ ok: false, error: `Unknown token: ${sym}` }, { status: 404 });
    }
    const gaps = await store.listWeekendGaps({ symbol: spec.symbol });
    return Response.json({ ok: true, token: spec, count: gaps.length, gaps });
  }

  return new Response("Weekend Tape Worker ready", { status: 200 });
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
  async scheduled(_controller: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
    await runScheduledSync(env, false);
  },
};
