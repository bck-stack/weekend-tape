import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CoinGeckoClient } from "../src/coingecko/client.js";
import { handleRequest } from "../src/index.js";
import { buildWeekendWindows } from "../src/market/calendar.js";
import { YahooFinanceClient } from "../src/market/yahoo.js";
import { checkpointUtcMs } from "../src/metrics/engine.js";
import {
  base58Decode,
  base58Encode,
  buildMemoMessage,
  buildSignedMemoTransaction,
  MEMO_PROGRAM_ID,
  createSealStore,
  memoText,
  MemorySealStore,
  readCheckpoint,
  SEAL_DELAY_MS,
  SEAL_MEMO_PATTERN,
  sealDueCheckpoints,
  sha256Hex,
  signerFromSecret,
} from "../src/seal/weekendSeal.js";
import { MemoryTapeStore } from "../src/storage/tapeStore.js";
import { syncUniverseHistory } from "../src/sync/backfill.js";
import { getTokenBySymbol } from "../src/universe/tokens.js";

function body(name: string): unknown {
  return (JSON.parse(readFileSync(resolve(process.cwd(), "fixtures", name), "utf8")) as { body: unknown }).body;
}

async function seededStore() {
  const store = new MemoryTapeStore();
  await syncUniverseHistory({
    store,
    coingecko: new CoinGeckoClient({
      mode: "pro",
      apiKey: "CG-k",
      minIntervalMs: 0,
      fetchFn: (async (u: RequestInfo | URL) =>
        new Response(JSON.stringify(body(String(u).includes("/ohlcv/hour") ? "tslax_ohlcv_1000h.json" : "tslax_pool.json")), {
          status: 200,
        })) as typeof fetch,
    }),
    yahoo: new YahooFinanceClient({
      fetchFn: (async () => new Response(JSON.stringify(body("stock_tsla_yahoo.json")), { status: 200 })) as typeof fetch,
    }),
    tokens: [getTokenBySymbol("TSLAx")!],
    full: true,
    maxPagesPerToken: 1,
    nowMs: Date.parse("2026-12-02T18:00:00Z"),
  });
  return store;
}

async function testSecret(): Promise<{ secret: string; publicKey: Uint8Array }> {
  const kp = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", kp.privateKey)) as JsonWebKey;
  const dec = (s: string) => Uint8Array.from(Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64"));
  const seed = dec(jwk.d!);
  const pub = dec(jwk.x!);
  return { secret: base58Encode(Uint8Array.from([...seed, ...pub])), publicKey: pub };
}

describe("pre-open Solana seals", () => {
  it("reads each checkpoint exactly as the scored study does", async () => {
    const store = await seededStore();
    const gaps = (await store.listWeekendGaps({ symbol: "TSLAx", status: "complete" })).filter(
      (g) => g.checkpoint !== "mon_pre_open"
    );
    expect(gaps.length).toBeGreaterThan(5);
    const candles = await store.getTokenOhlcv("TSLAx");
    const windows = buildWeekendWindows("2026-08-01", "2026-12-31");
    for (const g of gaps) {
      const w = windows.find((x) => x.id === g.windowId)!;
      const r = readCheckpoint(w, g.checkpoint, g.stockClosePrice, candles, g.poolLiquidityUsd);
      expect(r).not.toBeNull();
      expect(r!.impliedGapPct).toBeCloseTo(g.impliedGapPct, 12);
      expect(r!.vwapHours).toBe(g.preOpenVwapHours);
    }
  });

  it("encodes base58 and builds a signed one-instruction Memo transaction", async () => {
    const bytes = Uint8Array.from([0, 0, 1, 2, 255, 7]);
    expect(base58Decode(base58Encode(bytes))).toEqual(bytes);
    expect(base58Decode(MEMO_PROGRAM_ID).length).toBe(32);

    const { secret, publicKey } = await testSecret();
    const signer = await signerFromSecret(secret);
    expect(signer.publicKey).toEqual(publicKey);
    const blockhash = base58Encode(new Uint8Array(32).fill(9));
    const { wire, signature } = await buildSignedMemoTransaction(signer, blockhash, "weekend-tape:v1:test");
    const message = buildMemoMessage(publicKey, blockhash, "weekend-tape:v1:test");
    expect(wire[0]).toBe(1);
    expect(wire.slice(65)).toEqual(message);
    const verifyKey = await crypto.subtle.importKey("raw", publicKey, { name: "Ed25519" }, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "Ed25519" }, verifyKey, base58Decode(signature), message)).toBe(true);
    expect(new TextDecoder().decode(message.slice(message.length - 20))).toBe("weekend-tape:v1:test");
  });

  it("seals passed checkpoints once, before the open only, with the hash of the served payload", async () => {
    const store = await seededStore();
    const gap = (await store.listWeekendGaps({ symbol: "TSLAx", status: "complete" })).find(
      (g) => g.checkpoint === "mon_pre_market"
    )!;
    const w = buildWeekendWindows("2026-08-01", "2026-12-31").find((x) => x.id === gap.windowId)!;
    const { secret } = await testSecret();
    const sent: string[] = [];
    const fakeRpc = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      const req = JSON.parse(String(init?.body));
      if (req.method === "getLatestBlockhash") {
        return Response.json({ result: { value: { blockhash: base58Encode(new Uint8Array(32).fill(3)), lastValidBlockHeight: 1 } } });
      }
      if (req.method === "sendTransaction") {
        const wire = Buffer.from(req.params[0], "base64");
        sent.push(new TextDecoder().decode(wire).split("weekend-tape:v1:")[1] ?? "");
        return Response.json({ result: "sig" });
      }
      return Response.json({ result: { value: [{ confirmationStatus: "confirmed", err: null }] } });
    }) as typeof fetch;
    const seals = new MemorySealStore();
    const atMonday = checkpointUtcMs(w, "mon_pre_market") + SEAL_DELAY_MS + 60_000;

    const first = await sealDueCheckpoints({ store, seals, secretKey: secret, rpcUrl: "https://api.devnet.solana.com", nowMs: atMonday, fetchFn: fakeRpc, sleep: async () => {} });
    expect(first.sealed).toEqual([`${w.id}:fri_after_hours`, `${w.id}:sun_pre_futures`, `${w.id}:mon_pre_market`]);
    expect(sent).toHaveLength(3);

    const again = await sealDueCheckpoints({ store, seals, secretKey: secret, nowMs: atMonday + 900_000, fetchFn: fakeRpc, sleep: async () => {} });
    expect(again.sealed).toEqual([]);

    const stored = await seals.get(`${w.id}:mon_pre_market`);
    expect(stored).not.toBeNull();
    expect(await sha256Hex(stored!.payload)).toBe(stored!.sha256);
    expect(stored!.memo).toBe(`weekend-tape:v1:${w.id}:mon_pre_market:${stored!.sha256}`);
    expect(sent[2]).toBe(`${w.id}:mon_pre_market:${stored!.sha256}`);
    const payload = JSON.parse(stored!.payload) as { readings: Array<{ symbol: string; impliedGapPct: number }> };
    expect(payload.readings[0].symbol).toBe("TSLAx");
    expect(payload.readings[0].impliedGapPct).toBeCloseTo(gap.impliedGapPct, 7);

    const fresh = new MemorySealStore();
    const late = await sealDueCheckpoints({ store, seals: fresh, secretKey: secret, nowMs: w.openUtcMs + 60_000, fetchFn: fakeRpc, sleep: async () => {} });
    expect(late.sealed).toEqual([]);
    const noKey = await sealDueCheckpoints({ store, seals: fresh, nowMs: atMonday, fetchFn: fakeRpc });
    expect(noKey.sealed).toEqual([]);
  });
});

describe("seal addresses with real weekend ids", () => {
  // 12 Dec: the first live seal (2026-12-11_to_2026-12-14) 404'd at its payload URL and the
  // verifier rejected its memo, because both patterns only allowed digits and dashes.
  const w = buildWeekendWindows("2026-12-01", "2026-12-31").find((x) => x.id.startsWith("2026-12-11"))!;

  it("serves the hashed JSON byte for byte at /api/seals/<weekend>/<checkpoint>.json", async () => {
    expect(w.id).toBe("2026-12-11_to_2026-12-14");
    const payload = JSON.stringify({ window: { id: w.id }, readings: [] });
    const sha256 = await sha256Hex(payload);
    await createSealStore().put({
      id: `${w.id}:fri_after_hours`, windowId: w.id, checkpoint: "fri_after_hours", checkpointUtc: "2026-12-12T01:00:00.000Z",
      payload, sha256, memo: memoText(w.id, "fri_after_hours", sha256), network: "devnet", signature: "sig", sealedAt: "2026-12-12T01:30:37.655Z",
    });
    const res = await handleRequest(new Request(`http://localhost/api/seals/${w.id}/fri_after_hours.json`), {}, new MemoryTapeStore());
    expect(res.status).toBe(200);
    expect(await sha256Hex(await res.text())).toBe(sha256);
  });

  it("verify-seal.mjs accepts the memo memoText writes", () => {
    const memo = memoText(w.id, "fri_after_hours", "a".repeat(64));
    expect(memo).toMatch(SEAL_MEMO_PATTERN);
    const script = readFileSync(resolve(process.cwd(), "scripts", "verify-seal.mjs"), "utf8");
    expect(script).toContain(`memo.match(/${SEAL_MEMO_PATTERN.source}/)`);
  });
});
