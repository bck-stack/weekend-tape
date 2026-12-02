export interface Env {
  TAPE_DB?: D1Database;
  COINGECKO_API_KEY?: string;
  COINGECKO_API_MODE?: string;
  STOCK_DATA_PROVIDER?: string;
  WEEKEND_WINDOW_HOURS?: string;
  OPENROUTER_API_KEY?: string;
  OPENROUTER_MODEL?: string;
}

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/api/health") {
    return Response.json({
      ok: true,
      service: "weekend-tape",
      mode: env.COINGECKO_API_MODE || "public",
    });
  }
  return new Response("Weekend Tape Worker ready", { status: 200 });
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handleRequest(request, env);
  },
};
