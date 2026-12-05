import { describe, expect, it, vi } from "vitest";

const captured: Array<{ message: string; where: string }> = [];
vi.mock("../src/observability.js", async (orig) => ({
  ...(await orig<typeof import("../src/observability.js")>()),
  captureError: (err: unknown, where: string) => {
    captured.push({ message: err instanceof Error ? err.message : String(err), where });
  },
}));

const { checkRefreshGap } = await import("../src/index.js");

const NOW = Date.parse("2026-12-06T12:00:00Z");
const storeFinishedAt = (finishedAt: string | null) => ({
  listSyncRuns: async () =>
    finishedAt
      ? [{ id: "r", mode: "incremental", startedAt: finishedAt, finishedAt, tokensSynced: 11, gapsComputed: 0, errors: [] }]
      : [],
});

describe("refresh gap alert", () => {
  it("stays quiet while the 15-minute timer keeps running", async () => {
    captured.length = 0;
    expect(await checkRefreshGap(storeFinishedAt("2026-12-06T11:44:00Z"), NOW)).toBeNull();
    expect(captured).toHaveLength(0);
  });

  it("reports to Sentry when the previous sync is older than 45 minutes", async () => {
    captured.length = 0;
    expect(await checkRefreshGap(storeFinishedAt("2026-12-06T09:00:00Z"), NOW)).toBe(180);
    expect(captured).toEqual([
      {
        message: "Data refresh gap: the previous sync finished 180 minutes ago (expected every 15)",
        where: "index.ts:refresh-gap",
      },
    ]);
  });

  it("says nothing on the very first sync", async () => {
    captured.length = 0;
    expect(await checkRefreshGap(storeFinishedAt(null), NOW)).toBeNull();
    expect(captured).toHaveLength(0);
  });
});
