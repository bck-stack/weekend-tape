import { describe, expect, it } from "vitest";
import type { IncomingMessage } from "node:http";
import { TursoD1 } from "../vercel/d1.js";
import { toRequest } from "../vercel/node-handler.js";

function fakeClient() {
  const calls: Array<{ sql: string; args: unknown[] }> = [];
  const resultSet = (rows: unknown[][], columns: string[], affected = 0) => ({
    columns,
    rows,
    rowsAffected: affected,
    lastInsertRowid: undefined,
  });
  const client = {
    calls,
    async execute(stmt: { sql: string; args: unknown[] }) {
      calls.push(stmt);
      if (stmt.sql.startsWith("SELECT")) return resultSet([["TSLAx", 412.5]], ["symbol", "close"]);
      return resultSet([], [], 1);
    },
    async batch(stmts: Array<{ sql: string; args: unknown[] }>, mode: string) {
      expect(mode).toBe("write");
      stmts.forEach((s) => calls.push(s));
      return stmts.map(() => resultSet([], [], 1));
    },
  };
  return client;
}

describe("Turso D1 facade", () => {
  it("returns D1-shaped rows from all() and first()", async () => {
    const client = fakeClient();
    const db = new TursoD1(client as never);
    const all = await db.prepare("SELECT symbol, close FROM token_ohlcv WHERE symbol = ?1").bind("TSLAx").all();
    expect(all.results).toEqual([{ symbol: "TSLAx", close: 412.5 }]);
    expect(await db.prepare("SELECT symbol, close FROM t").first()).toEqual({ symbol: "TSLAx", close: 412.5 });
    expect(await db.prepare("SELECT symbol, close FROM t").first("close")).toBe(412.5);
    expect(client.calls[0].args).toEqual(["TSLAx"]);
  });

  it("sends undefined bindings as SQL NULL and batches writes together", async () => {
    const client = fakeClient();
    const db = new TursoD1(client as never);
    const stmt = db.prepare("INSERT INTO t (a, b) VALUES (?1, ?2)");
    const out = await db.batch([stmt.bind(1, undefined), stmt.bind(2, "x")]);
    expect(out).toHaveLength(2);
    expect(client.calls.map((c) => c.args)).toEqual([[1, null], [2, "x"]]);
    expect((await stmt.bind(3, 4).run()).meta.changes).toBe(1);
  });
});

describe("Node request bridge", () => {
  const message = (headers: Record<string, string>) =>
    ({ method: "GET", url: "/live?x=1", headers } as unknown as IncomingMessage);

  it("rebuilds the public URL from the forwarded host and protocol", () => {
    const req = toRequest(message({ host: "internal", "x-forwarded-host": "weekend-tape.vercel.app", "x-forwarded-proto": "https" }));
    expect(req.url).toBe("https://weekend-tape.vercel.app/live?x=1");
  });

  it("takes the client address from Vercel, never from the client", () => {
    const spoofed = toRequest(message({ host: "a", "cf-connecting-ip": "1.1.1.1", "x-real-ip": "203.0.113.9" }));
    expect(spoofed.headers.get("cf-connecting-ip")).toBe("203.0.113.9");
    const none = toRequest(message({ host: "a", "cf-connecting-ip": "1.1.1.1" }));
    expect(none.headers.get("cf-connecting-ip")).toBeNull();
  });
});
