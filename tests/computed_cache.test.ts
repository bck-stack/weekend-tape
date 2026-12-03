import { describe, expect, it, vi } from "vitest";
import { cachedResult } from "../src/index.js";

function fakeDb() {
  const rows = new Map<string, { body: string; created_at: number }>();
  const db = {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            async first() {
              return rows.get(String(args[0])) ?? null;
            },
            async run() {
              if (sql.startsWith("INSERT")) rows.set(String(args[0]), { body: String(args[1]), created_at: Number(args[2]) });
              return {};
            },
          };
        },
      };
    },
  };
  return { db: db as unknown as D1Database, rows };
}

describe("computed result cache", () => {
  it("reuses a stored result until it expires", async () => {
    const { db } = fakeDb();
    const compute = vi.fn(async () => ({ hitRate: 0.62, n: 152 }));
    const t0 = Date.parse("2026-12-05T12:00:00Z");
    expect(await cachedResult(db, "k", 60, compute, t0)).toEqual({ hitRate: 0.62, n: 152 });
    expect(await cachedResult(db, "k", 60, compute, t0 + 59_000)).toEqual({ hitRate: 0.62, n: 152 });
    expect(compute).toHaveBeenCalledTimes(1);
    await cachedResult(db, "k", 60, compute, t0 + 61_000);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("keys results separately", async () => {
    const { db } = fakeDb();
    await cachedResult(db, "leaderboard:v1:sun_pre_futures", 60, async () => "a");
    expect(await cachedResult(db, "leaderboard:v1:mon_pre_open", 60, async () => "b")).toBe("b");
  });

  it("still answers when the cache table is unavailable", async () => {
    const broken = {
      prepare() {
        throw new Error("no such table: computed_cache");
      },
    } as unknown as D1Database;
    expect(await cachedResult(broken, "k", 60, async () => 7)).toBe(7);
    expect(await cachedResult(undefined, "k", 60, async () => 8)).toBe(8);
  });
});
