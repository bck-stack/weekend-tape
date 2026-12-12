/**
 * Pre-open seals: once a checkpoint has passed (Fri 20:00 ET, Sun 18:00 ET, Mon 04:00 ET),
 * the refresh job writes what Solana said at that checkpoint to Solana as a Memo, before Monday's
 * open. The memo carries the SHA-256 of a JSON payload that the site serves verbatim
 * (/api/seals/<id>.json), so anyone can check that the reading was public before the open and
 * has not changed since.
 *
 * No Solana SDK: the transaction is one legacy message with one Memo instruction, signed with
 * WebCrypto Ed25519, which both Node 22 and Cloudflare Workers provide.
 */
import type { OhlcvCandle } from "../coingecko/client.js";
import type { WeekendWindow } from "../market/calendar.js";
import { buildWeekendWindows, addCalendarDays, formatUtcMsToEtDate } from "../market/calendar.js";
import {
  CHECKPOINT_LABELS,
  checkpointUtcMs,
  computeVwapOverPreOpenWindow,
  DEFAULT_PREOPEN_HOURS,
  findCloseCandle,
  isBasisPlausible,
  MIN_TRUSTWORTHY_POOL_RESERVE_USD,
  type CheckpointId,
} from "../metrics/engine.js";
import type { TapeStore } from "../storage/tapeStore.js";
import { TOKEN_UNIVERSE } from "../universe/tokens.js";

export const MEMO_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const SEALED_CHECKPOINTS: CheckpointId[] = ["fri_after_hours", "sun_pre_futures", "mon_pre_market"];
/** Wait this long after a checkpoint so the last hourly candle before it has been published. */
export const SEAL_DELAY_MS = 20 * 60 * 1000;
export const DEFAULT_SEAL_RPC = "https://api.devnet.solana.com";

// ---------- readings ----------

export interface CheckpointReading {
  symbol: string;
  underlying: string;
  pool: string;
  fridayStockClose: number;
  tokenFridayClose: number;
  vwap: number;
  vwapHours: number;
  impliedOpen: number;
  impliedGapPct: number;
}

/**
 * What Solana said at one checkpoint, computed exactly as the scored study computes it
 * (evaluateWeekendWindows): basis-adjusted 4 h VWAP of hourly candles that finished before the
 * checkpoint. Returns null when the scored study would mark the weekend unusable.
 */
export function readCheckpoint(
  w: WeekendWindow,
  checkpoint: CheckpointId,
  fridayStockClose: number,
  candles: OhlcvCandle[],
  poolLiquidityUsd: number | null,
  preOpenHours = DEFAULT_PREOPEN_HOURS
): Omit<CheckpointReading, "symbol" | "underlying" | "pool"> | null {
  const sorted = [...candles].sort((a, b) => a.timestampSec - b.timestampSec);
  const closeSec = Math.floor(w.closeUtcMs / 1000);
  const cutoffUtcMs = Math.min(checkpointUtcMs(w, checkpoint), w.openUtcMs);
  const cutoffSec = Math.floor(cutoffUtcMs / 1000);
  const weekendCandles = sorted.filter((c) => c.timestampSec >= closeSec && c.timestampSec + 3600 <= cutoffSec);
  const friTokenCandle = findCloseCandle(sorted, w.closeUtcMs);
  const stats = computeVwapOverPreOpenWindow(weekendCandles, w.closeUtcMs, cutoffUtcMs, preOpenHours);
  if (!friTokenCandle || stats.vwap === null) return null;
  const fridayPremiumPct = (friTokenCandle.close - fridayStockClose) / fridayStockClose;
  const rawTokenGapPct = (stats.vwap - fridayStockClose) / fridayStockClose;
  const thinPool = poolLiquidityUsd === null || poolLiquidityUsd < MIN_TRUSTWORTHY_POOL_RESERVE_USD;
  if (!isBasisPlausible(fridayPremiumPct) || (thinPool && !isBasisPlausible(rawTokenGapPct))) return null;
  const impliedOpen = stats.vwap / (friTokenCandle.close / fridayStockClose);
  return {
    fridayStockClose,
    tokenFridayClose: friTokenCandle.close,
    vwap: stats.vwap,
    vwapHours: stats.candleCount,
    impliedOpen,
    impliedGapPct: (impliedOpen - fridayStockClose) / fridayStockClose,
  };
}

function round(x: number, digits = 8): number {
  return Number(x.toFixed(digits));
}

export interface SealPayload {
  v: 1;
  project: "weekend-tape";
  window: { id: string; fridayCloseEt: string; mondayOpenEt: string; mondayOpenUtc: string };
  checkpoint: CheckpointId;
  checkpointLabel: string;
  checkpointUtc: string;
  method: string;
  readings: CheckpointReading[];
}

/** The payload string is what gets hashed and served; keys are written in a fixed order. */
export function serializePayload(p: SealPayload): string {
  return JSON.stringify(p, null, 0);
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function sealId(windowId: string, checkpoint: CheckpointId): string {
  return `${windowId}:${checkpoint}`;
}

export function memoText(windowId: string, checkpoint: CheckpointId, hash: string): string {
  return `weekend-tape:v1:${windowId}:${checkpoint}:${hash}`;
}

/** A weekend id as calendar.ts builds it: "2026-12-11_to_2026-12-14". */
const WINDOW_ID = String.raw`\d{4}-\d{2}-\d{2}_to_\d{4}-\d{2}-\d{2}`;
/** The memo memoText writes; scripts/verify-seal.mjs carries the same pattern (pinned by a test). */
export const SEAL_MEMO_PATTERN = new RegExp(String.raw`^weekend-tape:v1:(${WINDOW_ID}):([a-z_]+):([0-9a-f]{64})$`);
/** Where a seal's hashed JSON is served: /api/seals/<weekend id>/<checkpoint>.json. */
export const SEAL_PAYLOAD_PATH = new RegExp(String.raw`^/api/seals/(${WINDOW_ID})/([a-z_]+)\.json$`);

export async function buildSealPayload(
  store: Pick<TapeStore, "listTokens" | "getEquityBars" | "getTokenOhlcv">,
  w: WeekendWindow,
  checkpoint: CheckpointId,
  preOpenHours = DEFAULT_PREOPEN_HOURS
): Promise<SealPayload> {
  const tokens = new Map((await store.listTokens()).map((t) => [t.symbol, t]));
  const readings: CheckpointReading[] = [];
  for (const spec of TOKEN_UNIVERSE) {
    const bars = await store.getEquityBars(spec.underlying);
    const friBar = bars.find((b) => b.dateEt === w.closeDateEt);
    if (!friBar) continue;
    const candles = await store.getTokenOhlcv(spec.symbol, Math.floor(w.closeUtcMs / 1000) - 8 * 3600);
    const record = tokens.get(spec.symbol);
    const reading = readCheckpoint(w, checkpoint, friBar.close, candles, record?.liquidityUsd ?? null, preOpenHours);
    if (!reading) continue;
    readings.push({
      symbol: spec.symbol,
      underlying: spec.underlying,
      pool: record?.poolAddress || spec.poolAddress,
      fridayStockClose: round(reading.fridayStockClose, 6),
      tokenFridayClose: round(reading.tokenFridayClose, 6),
      vwap: round(reading.vwap, 6),
      vwapHours: reading.vwapHours,
      impliedOpen: round(reading.impliedOpen, 6),
      impliedGapPct: round(reading.impliedGapPct),
    });
  }
  return {
    v: 1,
    project: "weekend-tape",
    window: {
      id: w.id,
      fridayCloseEt: w.closeDateEt,
      mondayOpenEt: w.openDateEt,
      mondayOpenUtc: new Date(w.openUtcMs).toISOString(),
    },
    checkpoint,
    checkpointLabel: CHECKPOINT_LABELS[checkpoint],
    checkpointUtc: new Date(Math.min(checkpointUtcMs(w, checkpoint), w.openUtcMs)).toISOString(),
    method:
      "impliedOpen = 4h VWAP of CoinGecko hourly candles that closed before the checkpoint / (token Friday close / stock Friday close); impliedGapPct = impliedOpen / stock Friday close - 1",
    readings,
  };
}

// ---------- base58 / encoding ----------

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58Encode(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}

export function base58Decode(text: string): Uint8Array {
  let n = 0n;
  for (const ch of text) {
    const i = B58.indexOf(ch);
    if (i < 0) throw new Error("invalid base58");
    n = n * 58n + BigInt(i);
  }
  const bytes: number[] = [];
  while (n > 0n) {
    bytes.unshift(Number(n % 256n));
    n /= 256n;
  }
  for (const ch of text) {
    if (ch !== "1") break;
    bytes.unshift(0);
  }
  return Uint8Array.from(bytes);
}

function compactU16(n: number): number[] {
  const out: number[] = [];
  let rem = n;
  for (;;) {
    let elem = rem & 0x7f;
    rem >>= 7;
    if (rem === 0) {
      out.push(elem);
      return out;
    }
    elem |= 0x80;
    out.push(elem);
  }
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

// ---------- transaction ----------

export interface SealSigner {
  publicKey: Uint8Array;
  sign(message: Uint8Array): Promise<Uint8Array>;
}

/** A Solana secret key is 64 bytes: the Ed25519 seed followed by the public key. */
export async function signerFromSecret(secret: string): Promise<SealSigner> {
  const raw = secret.trim().startsWith("[")
    ? Uint8Array.from(JSON.parse(secret) as number[])
    : base58Decode(secret.trim());
  if (raw.length !== 64) throw new Error("seal key must be a 64-byte Solana secret key");
  const seed = raw.slice(0, 32);
  const publicKey = raw.slice(32);
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: "OKP", crv: "Ed25519", d: b64url(seed), x: b64url(publicKey) },
    { name: "Ed25519" },
    false,
    ["sign"]
  );
  return {
    publicKey,
    async sign(message: Uint8Array) {
      return new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, key, message));
    },
  };
}

/** Legacy message: payer (signer, writable) + Memo program; one Memo instruction naming the payer. */
export function buildMemoMessage(payer: Uint8Array, recentBlockhash: string, memo: string): Uint8Array {
  const program = base58Decode(MEMO_PROGRAM_ID);
  const blockhash = base58Decode(recentBlockhash);
  if (payer.length !== 32 || program.length !== 32 || blockhash.length !== 32) {
    throw new Error("bad key or blockhash length");
  }
  const data = new TextEncoder().encode(memo);
  const bytes: number[] = [
    1, 0, 1, // header: 1 signature, 0 read-only signed, 1 read-only unsigned (the program)
    ...compactU16(2),
    ...payer,
    ...program,
    ...blockhash,
    ...compactU16(1), // one instruction
    1, // program id index
    ...compactU16(1),
    0, // the payer signs the memo
    ...compactU16(data.length),
    ...data,
  ];
  return Uint8Array.from(bytes);
}

export async function buildSignedMemoTransaction(
  signer: SealSigner,
  recentBlockhash: string,
  memo: string
): Promise<{ wire: Uint8Array; signature: string }> {
  const message = buildMemoMessage(signer.publicKey, recentBlockhash, memo);
  const sig = await signer.sign(message);
  const wire = Uint8Array.from([...compactU16(1), ...sig, ...message]);
  return { wire, signature: base58Encode(sig) };
}

type FetchFn = typeof fetch;

async function rpc<T>(fetchFn: FetchFn, url: string, method: string, params: unknown[]): Promise<T> {
  const res = await fetchFn(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json = (await res.json()) as { result?: T; error?: { message?: string } };
  if (json.error || json.result === undefined) {
    throw new Error(`${method} failed: ${json.error?.message || res.status}`);
  }
  return json.result;
}

export async function sendMemo(
  signer: SealSigner,
  memo: string,
  rpcUrl: string,
  fetchFn: FetchFn = fetch,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))
): Promise<{ signature: string; confirmed: boolean }> {
  const latest = await rpc<{ value: { blockhash: string } }>(fetchFn, rpcUrl, "getLatestBlockhash", [
    { commitment: "confirmed" },
  ]);
  const { wire, signature } = await buildSignedMemoTransaction(signer, latest.value.blockhash, memo);
  await rpc<string>(fetchFn, rpcUrl, "sendTransaction", [
    toBase64(wire),
    { encoding: "base64", preflightCommitment: "confirmed" },
  ]);
  for (let i = 0; i < 10; i += 1) {
    const st = await rpc<{ value: Array<{ confirmationStatus?: string; err: unknown } | null> }>(
      fetchFn,
      rpcUrl,
      "getSignatureStatuses",
      [[signature]]
    );
    const s = st.value[0];
    if (s && s.err) throw new Error(`memo transaction failed: ${JSON.stringify(s.err)}`);
    if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) {
      return { signature, confirmed: true };
    }
    await sleep(1500);
  }
  return { signature, confirmed: false };
}

// ---------- storage ----------

export interface StoredSeal {
  id: string;
  windowId: string;
  checkpoint: CheckpointId;
  checkpointUtc: string;
  payload: string;
  sha256: string;
  memo: string;
  network: "devnet" | "mainnet-beta";
  signature: string;
  sealedAt: string;
}

export interface SealStore {
  get(id: string): Promise<StoredSeal | null>;
  put(seal: StoredSeal): Promise<void>;
  listForWindow(windowId: string): Promise<StoredSeal[]>;
  listRecent(limit: number): Promise<StoredSeal[]>;
}

export class MemorySealStore implements SealStore {
  private rows = new Map<string, StoredSeal>();
  async get(id: string) {
    return this.rows.get(id) ?? null;
  }
  async put(seal: StoredSeal) {
    this.rows.set(seal.id, seal);
  }
  async listForWindow(windowId: string) {
    return [...this.rows.values()].filter((s) => s.windowId === windowId).sort((a, b) => a.checkpointUtc.localeCompare(b.checkpointUtc));
  }
  async listRecent(limit: number) {
    return [...this.rows.values()].sort((a, b) => b.sealedAt.localeCompare(a.sealedAt)).slice(0, limit);
  }
}

const CREATE_SEALS_SQL = `CREATE TABLE IF NOT EXISTS weekend_seals (
  id TEXT PRIMARY KEY,
  window_id TEXT NOT NULL,
  checkpoint TEXT NOT NULL,
  checkpoint_utc TEXT NOT NULL,
  payload TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  memo TEXT NOT NULL,
  network TEXT NOT NULL,
  signature TEXT NOT NULL,
  sealed_at TEXT NOT NULL
)`;

function rowToSeal(r: Record<string, unknown>): StoredSeal {
  return {
    id: String(r.id),
    windowId: String(r.window_id),
    checkpoint: String(r.checkpoint) as CheckpointId,
    checkpointUtc: String(r.checkpoint_utc),
    payload: String(r.payload),
    sha256: String(r.sha256),
    memo: String(r.memo),
    network: String(r.network) as StoredSeal["network"],
    signature: String(r.signature),
    sealedAt: String(r.sealed_at),
  };
}

export class D1SealStore implements SealStore {
  private ready: Promise<unknown> | null = null;
  constructor(private db: D1Database) {}
  private ensure() {
    this.ready ??= this.db.prepare(CREATE_SEALS_SQL).run();
    return this.ready;
  }
  async get(id: string) {
    await this.ensure();
    const r = await this.db.prepare(`SELECT * FROM weekend_seals WHERE id = ?1`).bind(id).first<Record<string, unknown>>();
    return r ? rowToSeal(r) : null;
  }
  async put(s: StoredSeal) {
    await this.ensure();
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO weekend_seals (id, window_id, checkpoint, checkpoint_utc, payload, sha256, memo, network, signature, sealed_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)`
      )
      .bind(s.id, s.windowId, s.checkpoint, s.checkpointUtc, s.payload, s.sha256, s.memo, s.network, s.signature, s.sealedAt)
      .run();
  }
  async listForWindow(windowId: string) {
    await this.ensure();
    const res = await this.db
      .prepare(`SELECT * FROM weekend_seals WHERE window_id = ?1 ORDER BY checkpoint_utc`)
      .bind(windowId)
      .all<Record<string, unknown>>();
    return (res.results ?? []).map(rowToSeal);
  }
  async listRecent(limit: number) {
    await this.ensure();
    const res = await this.db
      .prepare(`SELECT * FROM weekend_seals ORDER BY sealed_at DESC LIMIT ?1`)
      .bind(limit)
      .all<Record<string, unknown>>();
    return (res.results ?? []).map(rowToSeal);
  }
}

const memoryFallback = new MemorySealStore();
export function createSealStore(db?: D1Database): SealStore {
  return db ? new D1SealStore(db) : memoryFallback;
}

// ---------- the job ----------

export interface SealJobOptions {
  store: Pick<TapeStore, "listTokens" | "getEquityBars" | "getTokenOhlcv">;
  seals: SealStore;
  secretKey?: string;
  rpcUrl?: string;
  nowMs?: number;
  preOpenHours?: number;
  fetchFn?: FetchFn;
  sleep?: (ms: number) => Promise<void>;
}

export interface SealJobResult {
  sealed: string[];
  skipped: string[];
}

/**
 * Seals every checkpoint of the current weekend that has passed (plus the publishing delay) and
 * is not sealed yet, as long as Monday's open has not come: a seal written after the open would
 * prove nothing, so none is written.
 */
export async function sealDueCheckpoints(opts: SealJobOptions): Promise<SealJobResult> {
  const result: SealJobResult = { sealed: [], skipped: [] };
  if (!opts.secretKey) return result;
  const nowMs = opts.nowMs ?? Date.now();
  const today = formatUtcMsToEtDate(nowMs);
  const windows = buildWeekendWindows(addCalendarDays(today, -7), addCalendarDays(today, 7));
  const w = windows.find((x) => nowMs >= x.closeUtcMs && nowMs < x.openUtcMs);
  if (!w) return result;
  const rpcUrl = opts.rpcUrl || DEFAULT_SEAL_RPC;
  const network: StoredSeal["network"] = rpcUrl.includes("devnet") ? "devnet" : "mainnet-beta";
  let signer: SealSigner | null = null;
  for (const checkpoint of SEALED_CHECKPOINTS) {
    const cpMs = checkpointUtcMs(w, checkpoint);
    const id = sealId(w.id, checkpoint);
    if (nowMs < cpMs + SEAL_DELAY_MS || cpMs >= w.openUtcMs) continue;
    if (await opts.seals.get(id)) continue;
    const payload = await buildSealPayload(opts.store, w, checkpoint, opts.preOpenHours);
    if (payload.readings.length === 0) {
      result.skipped.push(`${id}: no reading`);
      continue;
    }
    const body = serializePayload(payload);
    const hash = await sha256Hex(body);
    const memo = memoText(w.id, checkpoint, hash);
    signer ??= await signerFromSecret(opts.secretKey);
    const sent = await sendMemo(signer, memo, rpcUrl, opts.fetchFn, opts.sleep);
    await opts.seals.put({
      id,
      windowId: w.id,
      checkpoint,
      checkpointUtc: payload.checkpointUtc,
      payload: body,
      sha256: hash,
      memo,
      network,
      signature: sent.signature,
      sealedAt: new Date(nowMs).toISOString(),
    });
    result.sealed.push(id);
  }
  return result;
}

export function explorerUrl(signature: string, network: StoredSeal["network"]): string {
  return `https://explorer.solana.com/tx/${signature}${network === "devnet" ? "?cluster=devnet" : ""}`;
}
