import { describe, expect, it } from "vitest";
import { withEdgeCache } from "../vercel/edge-cache.js";

const H = "Vercel-CDN-Cache-Control";
const run = (path: string, init: RequestInit = {}, status = 200) =>
  withEdgeCache(new Request(`https://weekend-tape.test${path}`, init), new Response("x", { status, headers: { "content-type": "text/html" } }));

describe("edge cache", () => {
  it.each(["/", "/?checkpoint=mon_pre_market", "/monday", "/live", "/stocks/TSLAx", "/notes", "/notes/2026-12-11_to_2026-12-14", "/notes/2026-12-11_to_2026-12-14/card.png", "/overnight", "/embed/TSLAx", "/widget.js", "/api/leaderboard", "/favicon.png"])(
    "caches %s",
    (path) => {
      const res = run(path);
      expect(res.headers.get(H)).toMatch(/^max-age=\d+, stale-while-revalidate=\d+$/);
      expect(res.headers.get("content-type")).toBe("text/html");
    }
  );

  it.each(["/api/health", "/api/cron/sync", "/api/sync", "/api/notes/generate", "/api/seals", "/unknown"])("never caches %s", (path) => {
    expect(run(path).headers.get(H)).toBeNull();
  });

  it("leaves errors and writes alone", () => {
    expect(run("/", {}, 500).headers.get(H)).toBeNull();
    expect(run("/stocks/NOPE", {}, 404).headers.get(H)).toBeNull();
    expect(run("/", { method: "POST" }).headers.get(H)).toBeNull();
  });

  it("keeps the countdown page copy at five minutes", () => {
    expect(run("/monday").headers.get(H)).toBe("max-age=300, stale-while-revalidate=300");
  });
});
