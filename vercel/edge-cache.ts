/**
 * Lets Vercel's CDN answer repeat page views, so they do not run the function again.
 * Only public GET pages listed here are cached; health, sync and admin routes never are.
 * The header is read by Vercel alone and is not passed on to browsers.
 */
const HOUR = 3600;
const DAY = 24 * HOUR;

const RULES: Array<{ path: RegExp; fresh: number; stale: number }> = [
  // The countdown page changes at the Friday close and the Monday open, so its copy is short-lived.
  { path: /^\/(monday|live|api\/live)$/, fresh: 300, stale: 300 },
  { path: /^\/embed(\/[^/]+)?$/, fresh: 300, stale: 300 },
  { path: /^\/notes\/[^/]+\/card\.(png|svg)$/, fresh: HOUR, stale: DAY },
  { path: /^\/(favicon\.(png|ico)|apple-touch-icon\.png|robots\.txt)$/, fresh: DAY, stale: DAY },
  // Stored data changes only when the six-hour refresh lands.
  { path: /^\/$/, fresh: 1800, stale: 1800 },
  { path: /^\/(stocks|notes)\/[^/]+$/, fresh: 1800, stale: 1800 },
  { path: /^\/(notes|methodology|overnight|events|widget\/?|widget\.js)$/, fresh: 1800, stale: 1800 },
  { path: /^\/api\/(curve|leaderboard|gaps|gaps\/[^/]+|notes|overnight|events)$/, fresh: 1800, stale: 1800 },
];

export function withEdgeCache(request: Request, response: Response): Response {
  if ((request.method !== "GET" && request.method !== "HEAD") || response.status !== 200) return response;
  const { pathname } = new URL(request.url);
  const rule = RULES.find((r) => r.path.test(pathname));
  if (!rule) return response;
  const headers = new Headers(response.headers);
  headers.set("Vercel-CDN-Cache-Control", `max-age=${rule.fresh}, stale-while-revalidate=${rule.stale}`);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
