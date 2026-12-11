/**
 * A small D1-compatible facade over Turso (libSQL), so the Worker code that talks to
 * `env.TAPE_DB` runs unchanged on Vercel. Only the D1 calls this project uses are provided:
 * prepare().bind().all() / first() / run(), and batch().
 */
import { createClient, type Client, type InValue, type ResultSet } from "@libsql/client/web";

type Row = Record<string, unknown>;

function toArgs(values: unknown[]): InValue[] {
  return values.map((v) => (v === undefined ? null : (v as InValue)));
}

function toObjects(rs: ResultSet): Row[] {
  return rs.rows.map((row) => {
    const out: Row = {};
    rs.columns.forEach((name, i) => {
      out[name] = row[i];
    });
    return out;
  });
}

function meta(rs: ResultSet) {
  return {
    changes: rs.rowsAffected,
    last_row_id: rs.lastInsertRowid === undefined ? 0 : Number(rs.lastInsertRowid),
    rows_written: rs.rowsAffected,
  };
}

export class TursoStatement {
  constructor(
    private readonly client: Client,
    readonly sql: string,
    readonly args: InValue[] = []
  ) {}

  bind(...values: unknown[]): TursoStatement {
    return new TursoStatement(this.client, this.sql, toArgs(values));
  }

  async all<T = Row>(): Promise<{ results: T[]; success: true; meta: ReturnType<typeof meta> }> {
    const rs = await this.client.execute({ sql: this.sql, args: this.args });
    return { results: toObjects(rs) as T[], success: true, meta: meta(rs) };
  }

  async first<T = Row>(column?: string): Promise<T | null> {
    const rs = await this.client.execute({ sql: this.sql, args: this.args });
    const row = toObjects(rs)[0];
    if (!row) return null;
    return (column ? (row[column] as T) : (row as T)) ?? null;
  }

  async run(): Promise<{ results: Row[]; success: true; meta: ReturnType<typeof meta> }> {
    const rs = await this.client.execute({ sql: this.sql, args: this.args });
    return { results: toObjects(rs), success: true, meta: meta(rs) };
  }
}

export class TursoD1 {
  constructor(readonly client: Client) {}

  prepare(sql: string): TursoStatement {
    return new TursoStatement(this.client, sql);
  }

  async batch(statements: TursoStatement[]) {
    if (statements.length === 0) return [];
    const results = await this.client.batch(
      statements.map((s) => ({ sql: s.sql, args: s.args })),
      "write"
    );
    return results.map((rs) => ({ results: toObjects(rs), success: true as const, meta: meta(rs) }));
  }
}

export function createTursoD1(url: string, authToken: string, fetchFn?: typeof fetch): TursoD1 {
  return new TursoD1(createClient({ url, authToken, ...(fetchFn ? { fetch: fetchFn } : {}) }));
}
