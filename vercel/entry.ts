/**
 * Vercel entry point. The same request handler and refresh job as the Cloudflare Worker,
 * with D1 replaced by a Turso database and the Cron Trigger replaced by a Vercel cron that
 * calls /api/cron/sync with the project's CRON_SECRET.
 */
import * as Sentry from "@sentry/node";
import { handleRequest, runScheduledSync, type Env } from "../src/index.js";
import { reportResponse, sentryOptions } from "../src/observability.js";
import { createTursoD1 } from "./d1.js";
import { withDeadline } from "./deadline-fetch.js";
import { withEdgeCache } from "./edge-cache.js";
import { toNodeHandler } from "./node-handler.js";

const RELEASE = "weekend-tape@0.1.0";

// CoinGecko, Yahoo and the seal RPC call the global fetch; Turso gets the same function below.
const deadlineFetch = withDeadline(globalThis.fetch.bind(globalThis), (message, host) => {
  Sentry.withScope((scope) => {
    scope.setTag("caught_at", "vercel/deadline-fetch.ts");
    scope.setTag("upstream_host", host);
    Sentry.captureMessage(message, "warning");
  });
});
globalThis.fetch = deadlineFetch;

function buildEnv(): Env {
  const e = process.env;
  const url = (e.TURSO_DATABASE_URL || "").trim();
  const token = (e.TURSO_AUTH_TOKEN || "").trim();
  return {
    TAPE_DB: url ? (createTursoD1(url, token, deadlineFetch) as unknown as D1Database) : undefined,
    COINGECKO_API_KEY: e.COINGECKO_API_KEY,
    COINGECKO_API_MODE: e.COINGECKO_API_MODE,
    WEEKEND_WINDOW_HOURS: e.WEEKEND_WINDOW_HOURS,
    ADMIN_TOKEN: e.ADMIN_TOKEN,
    SEAL_SECRET_KEY: e.SEAL_SECRET_KEY,
    SEAL_RPC_URL: e.SEAL_RPC_URL,
    SENTRY_DSN: e.SENTRY_DSN,
    SENTRY_ENVIRONMENT: e.SENTRY_ENVIRONMENT,
  } as Env;
}

const env = buildEnv();
// Errors only, no tracing: the hooks that instrument other modules at load time just slow the cold start.
Sentry.init({ ...sentryOptions(env, RELEASE), enableRuntimeChannelInjection: false });

export async function handleVercelRequest(request: Request, runtimeEnv: Env = env): Promise<Response> {
  const url = new URL(request.url);
  try {
    if (url.pathname === "/api/cron/sync") {
      const secret = (process.env.CRON_SECRET || "").trim();
      if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
        return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
      }
      const run = await runScheduledSync(runtimeEnv, false);
      return Response.json({ ok: true, run });
    }
    return withEdgeCache(request, reportResponse(request, await handleRequest(request, runtimeEnv)));
  } catch (caught) {
    Sentry.captureException(caught);
    return new Response("Something went wrong on our side. Please try again in a minute.", {
      status: 500,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  } finally {
    await Sentry.flush(1500);
  }
}

export default toNodeHandler((request) => handleVercelRequest(request));
