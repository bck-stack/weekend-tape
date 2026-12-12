#!/usr/bin/env node
// Checks one pre-open seal without trusting Weekend Tape:
//   1. reads the Memo straight from a public Solana RPC,
//   2. downloads the reading the memo names,
//   3. recomputes its SHA-256 and compares it with the memo,
//   4. compares the transaction's block time with Monday's open in the reading.
// Usage: npm run verify-seal -- <transaction signature> [--rpc=<url>] [--site=<url>]
import { createHash } from "node:crypto";

const args = process.argv.slice(2);
const signature = args.find((a) => !a.startsWith("--"));
const opt = (name, fallback) => (args.find((a) => a.startsWith(`--${name}=`)) || "").split("=").slice(1).join("=") || fallback;
const rpc = opt("rpc", "https://api.devnet.solana.com");
const site = opt("site", "https://weekend-tape.vercel.app").replace(/\/$/, "");
if (!signature) {
  console.error("usage: npm run verify-seal -- <transaction signature> [--rpc=<url>] [--site=<url>]");
  process.exit(2);
}

const res = await fetch(rpc, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "getTransaction",
    params: [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }],
  }),
});
const tx = (await res.json()).result;
if (!tx) {
  console.error(`transaction not found on ${rpc}`);
  process.exit(1);
}
const memoIx = tx.transaction.message.instructions.find((i) => i.program === "spl-memo");
const memo = typeof memoIx?.parsed === "string" ? memoIx.parsed : "";
// Same pattern as SEAL_MEMO_PATTERN in src/seal/weekendSeal.ts (tests/seal.test.ts pins the two together).
const m = memo.match(/^weekend-tape:v1:(\d{4}-\d{2}-\d{2}_to_\d{4}-\d{2}-\d{2}):([a-z_]+):([0-9a-f]{64})$/);
if (!m) {
  console.error(`not a Weekend Tape seal memo: ${memo || "(no memo)"}`);
  process.exit(1);
}
const [, windowId, checkpoint, memoHash] = m;
const payloadUrl = `${site}/api/seals/${windowId}/${checkpoint}.json`;
const payloadText = await (await fetch(payloadUrl)).text();
const hash = createHash("sha256").update(payloadText, "utf8").digest("hex");
const payload = JSON.parse(payloadText);
const sealedAt = new Date(tx.blockTime * 1000);
const openAt = new Date(payload.window.mondayOpenUtc);

console.log(`memo:          ${memo}`);
console.log(`reading:       ${payloadUrl}`);
console.log(`sha256:        ${hash} ${hash === memoHash ? "= memo" : "!= memo"}`);
console.log(`on Solana at:  ${sealedAt.toISOString()} (block time)`);
console.log(`Monday open:   ${openAt.toISOString()} ${sealedAt < openAt ? "-> sealed before the open" : "-> NOT before the open"}`);
for (const r of payload.readings) {
  console.log(`  ${r.symbol.padEnd(7)} Solana said ${(r.impliedGapPct * 100).toFixed(2)}% at ${payload.checkpointLabel}`);
}
process.exit(hash === memoHash && sealedAt < openAt ? 0 : 1);
