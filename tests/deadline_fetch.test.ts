import { describe, expect, it } from "vitest";
import { withDeadline } from "../vercel/deadline-fetch.js";

/** A fetch that never answers until its signal aborts, like the upstream socket that stalled on 11 Dec. */
const stalledFetch: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
  });

describe("outbound request deadline", () => {
  it("fails a stalled request at the deadline and names the host", async () => {
    const reports: string[] = [];
    const f = withDeadline(stalledFetch, (_message, host) => reports.push(host), 50);
    const started = Date.now();
    await expect(f("https://api.coingecko.com/api/v3/ping")).rejects.toBeTruthy();
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(reports).toEqual(["api.coingecko.com"]);
  });

  it("passes an answered request through untouched and reports nothing", async () => {
    const reports: string[] = [];
    const f = withDeadline(async () => new Response("ok"), (_m, host) => reports.push(host), 50);
    expect(await (await f("https://example.test/x")).text()).toBe("ok");
    expect(reports).toEqual([]);
  });

  it("does not blame the host when the caller cancelled the request itself", async () => {
    const reports: string[] = [];
    const f = withDeadline(stalledFetch, (_m, host) => reports.push(host), 5_000);
    const own = new AbortController();
    const pending = f("https://example.test/x", { signal: own.signal });
    own.abort();
    await expect(pending).rejects.toBeTruthy();
    expect(reports).toEqual([]);
  });
});
