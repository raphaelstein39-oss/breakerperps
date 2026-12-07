import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { getAddressEncoder, getBase58Decoder } from "@solana/kit";
import { discriminator } from "../../packages/core/src/discriminator";
import { delegateAddress } from "../../packages/core/src/instructions";
import vectors from "../../packages/core/test/vectors.json";
import tripLogs from "../../packages/core/test/trip-logs.json";
import keeperTrip from "./fixtures/keeper-trip-tx.json";
import { BPF_UPGRADEABLE_LOADER } from "../../packages/core/src/loader";
import { PHOENIX_PERP_ASSET_MAP } from "../../packages/core/src/phoenix";
import { BREAKER_PROGRAM_ID } from "../../packages/core/src/program-id";
import { activity, bindArmings, deployment, marketRisks, permissionFor, ruleOnChain } from "../src/chain";
import type { Transport } from "../src/rpc";

const URL = "https://rpc.example/secure";
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
const fromHex = (h: string) => new Uint8Array(Buffer.from(h, "hex"));

interface FakeAccount {
  data: Uint8Array;
  owner: string;
  executable?: boolean;
}

interface FakeMessage {
  accountKeys: string[];
  instructions: { programIdIndex: number; accounts: number[]; data: string }[];
}

/** A json-encoded message with these instructions (account keys collected in order). */
function message(ixs: { program: string; accounts: string[]; data: Uint8Array }[]): FakeMessage {
  const keys: string[] = [];
  const at = (k: string) => (keys.includes(k) ? keys.indexOf(k) : keys.push(k) - 1);
  const instructions = ixs.map((ix) => ({ programIdIndex: at(ix.program), accounts: ix.accounts.map(at), data: getBase58Decoder().decode(ix.data) }));
  return { accountKeys: keys, instructions };
}

/**
 * C1 (REVIEW-GESAMT): activity() keeps only entries whose signature is a Solana signature (intro.ts isSignature), so
 * the fixtures' short names ("trip1") go out as real-looking base58 signatures (64 bytes) and come back by name.
 */
function fixtureSignature(name: string): string {
  const bytes = new Uint8Array(64).fill(0x7f);
  bytes[0] = 0xff;
  bytes.set(new TextEncoder().encode(name).slice(0, 62), 1);
  return getBase58Decoder().decode(bytes);
}

/** A JSON-RPC endpoint answering from fixed accounts, signatures and transactions. */
function fakeRpc(opts: {
  accounts?: Record<string, FakeAccount>;
  signatures?: { signature: string; confirmationStatus: string | null; err?: unknown }[];
  transactions?: Record<string, { err: unknown; logs: string[]; blockTime?: number; message?: FakeMessage }>;
  /** C1: send the signatures as written, not as fixture signatures. */
  rawSignatures?: boolean;
}): Transport & { methods: string[]; name: (signature: string) => string } {
  const methods: string[] = [];
  const names = new Map<string, string>();
  const out = (name: string) => {
    if (opts.rawSignatures) return name;
    const s = fixtureSignature(name);
    names.set(s, name);
    return s;
  };
  return {
    methods,
    name: (signature) => names.get(signature) ?? signature,
    sleep: async () => undefined,
    fetch: (async (_url: string, init: RequestInit) => {
      const { method, params } = JSON.parse(String(init.body)) as { method: string; params: unknown[] };
      methods.push(method);
      let result: unknown;
      if (method === "getAccountInfo") {
        const a = opts.accounts?.[params[0] as string];
        result = { context: { slot: 1 }, value: a ? { data: [b64(a.data), "base64"], owner: a.owner, executable: a.executable ?? false } : null };
      } else if (method === "getSignaturesForAddress") {
        result = (opts.signatures ?? []).map((s, i) => ({ slot: 100 - i, blockTime: 1_796_000_000 + i, err: s.err ?? null, ...s, signature: out(s.signature) }));
      } else if (method === "getTransaction") {
        const t = opts.transactions?.[names.get(params[0] as string) ?? (params[0] as string)];
        result = t ? { slot: 1, blockTime: t.blockTime ?? null, meta: { err: t.err, logMessages: t.logs }, transaction: t.message ? { message: t.message } : undefined } : null;
      } else throw new Error(`unexpected ${method}`);
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result }));
    }) as unknown as typeof fetch,
  };
}

test("market risk from the perp asset map bytes on chain (mainnet, slot 476769741): leverage tier 0 and risk factor 0", async () => {
  const data = new Uint8Array(gunzipSync(readFileSync(new globalThis.URL("./fixtures/perp-asset-map.mainnet.bin.gz", import.meta.url))));
  const rpc = fakeRpc({ accounts: { [PHOENIX_PERP_ASSET_MAP]: { data, owner: "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih" } } });
  const risks = await marketRisks(URL, rpc);
  expect(risks.get("SOL")).toEqual({ assetId: 0, maxLeverage: 25n, maintenanceFactorBps: 5000 });
  expect(risks.get("BTC")).toEqual({ assetId: 1, maxLeverage: 40n, maintenanceFactorBps: 5000 });
  expect(risks.get("ETH")).toEqual({ assetId: 2, maxLeverage: 25n, maintenanceFactorBps: 5000 });
  expect(rpc.methods).toEqual(["getAccountInfo"]);
});

function programAccounts(authority: string | null) {
  const enc = getAddressEncoder();
  const programData = "BPFLoader2111111111111111111111111111111111";
  const program = new Uint8Array(36);
  new DataView(program.buffer).setUint32(0, 2, true);
  program.set(enc.encode(programData as never), 4);
  const header = new Uint8Array(45 + 8);
  new DataView(header.buffer).setUint32(0, 3, true);
  new DataView(header.buffer).setBigUint64(4, 123n, true);
  if (authority) {
    header[12] = 1;
    header.set(enc.encode(authority as never), 13);
  }
  return {
    [BREAKER_PROGRAM_ID]: { data: program, owner: BPF_UPGRADEABLE_LOADER, executable: true },
    [programData]: { data: header, owner: BPF_UPGRADEABLE_LOADER },
  };
}

test("deployment: missing program, program with upgrade authority, frozen program", async () => {
  expect(await deployment(URL, fakeRpc({}))).toEqual({ deployed: false, upgradeAuthority: null });
  const auth = "US517G5965aydkZ46HS38QLi7UQiSojurfbQfKCELFx";
  expect(await deployment(URL, fakeRpc({ accounts: programAccounts(auth) }))).toEqual({ deployed: true, upgradeAuthority: auth });
  expect(await deployment(URL, fakeRpc({ accounts: programAccounts(null) }))).toEqual({ deployed: true, upgradeAuthority: null });
  // Lamports sent to the program address before a deploy: a system account, not a program.
  const placeholder = { [BREAKER_PROGRAM_ID]: { data: new Uint8Array(0), owner: "11111111111111111111111111111111", executable: false } };
  expect(await deployment(URL, fakeRpc({ accounts: placeholder }))).toEqual({ deployed: false, upgradeAuthority: null });
});

for (const c of vectors.cases) {
  test(`${c.name}: rule and permission read at the derived addresses`, async () => {
    const rpc = fakeRpc({
      accounts: {
        [c.rule]: { data: fromHex(c.ruleAccountData), owner: BREAKER_PROGRAM_ID },
        [c.permission]: { data: fromHex(vectors.permissionAccounts.granted), owner: vectors.phoenixProgramId },
      },
    });
    const r = await ruleOnChain(URL, c.wallet, rpc);
    expect(r.traderAccount).toBe(c.traderAccount);
    expect(r.ruleAddress).toBe(c.rule);
    expect(r.rule?.status).toBe(c.ruleStatus === 1 ? "armed" : "tripped");
    expect(r.rule?.nonce).toBe(BigInt(c.params.nonce));
    const p = await permissionFor(URL, c.wallet, c.traderAccount, BigInt(c.params.nonce), rpc);
    expect(p?.actionsRemaining).toBe(1n);
    expect(await permissionFor(URL, c.wallet, c.traderAccount, BigInt(c.params.nonce) - 1n, rpc)).toBeNull();
  });
}

// SPEC 8.3 (G1): a transaction counts only if one of its instructions calls
// Breaker with this rule account in the rule position, and log lines are read
// only from inside that invocation.
const B = BREAKER_PROGRAM_ID;
const RULE = "SysvarRent111111111111111111111111111111111";
const TRADER = vectors.cases[0]!.traderAccount;
const WALLET = vectors.cases[0]!.wallet;
const EVIL = "Stake11111111111111111111111111111111111111";
const u64le = (n: bigint) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, n, true); return b; };
const cat = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
const frame = (program: string, lines: string[], ok = true) => [`Program ${program} invoke [1]`, ...lines, ok ? `Program ${program} success` : `Program ${program} failed: custom program error: 0x1b77`];
const armLog = (nonce: bigint) => `Program log: breaker: armed asset_id=0 side=Long threshold_bps=22000 max_base_lots=200 min_base_lots=160 max_slippage_bps=150 expires_at=1796600000 nonce=${nonce}`;
const fakeTrip = ["Program log: breaker: trip before ec=1 mm=1 base_lots=500 mark_ticks=1 order_lots=200 min_fill=200 limit_ticks=1", "Program log: breaker: tripped after ec=9 mm=1 base_lots=300"];

async function armIx(nonce: bigint) {
  return { program: B, accounts: [WALLET, RULE, TRADER, "Perm1111111111111111111111111111111111111111"], data: cat(await discriminator("global:arm"), u64le(nonce), new Uint8Array(31)) };
}
async function tripIx(nonce: bigint) {
  const delegate = await delegateAddress(TRADER, nonce);
  return { program: B, accounts: [RULE, "EtrnLzgbS7nMMy5fbD42kXiUzGg8XQzJ972Xtk1cjWih", "Hawk11111111111111111111111111111111111111111", "Log11111111111111111111111111111111111111111", "G1oba1111111111111111111111111111111111111111", delegate, "Perm1111111111111111111111111111111111111111", TRADER], data: await discriminator("global:trip") };
}

test("activity: a transaction from another program that names the rule account and logs Breaker-looking lines is ignored", async () => {
  const rpc = fakeRpc({
    signatures: [{ signature: "evil", confirmationStatus: "confirmed" }, { signature: "evil2", confirmationStatus: "confirmed" }],
    transactions: {
      // Same data as Breaker's trip, rule account in trip's rule position, but another program.
      evil: { err: null, logs: frame(EVIL, fakeTrip), message: message([{ program: EVIL, accounts: [RULE], data: await discriminator("global:trip") }]) },
      // Breaker is called, but with the rule account in another position: not this rule's activity.
      evil2: { err: null, logs: [...frame(B, ["Program log: breaker: disarmed"])], message: message([{ program: B, accounts: [WALLET, "NotTheRu1e11111111111111111111111111111111", RULE], data: await discriminator("global:disarm") }]) },
    },
  });
  expect(await activity(URL, RULE, 12, rpc)).toEqual([]);
});

test("activity: lines logged by another instruction of the same transaction are not Breaker's receipt", async () => {
  const disarm = { program: B, accounts: [WALLET, RULE, TRADER, WALLET], data: await discriminator("global:disarm") };
  const rpc = fakeRpc({
    signatures: [{ signature: "mixed", confirmationStatus: "confirmed" }],
    transactions: {
      mixed: { err: null, logs: [...frame(EVIL, fakeTrip), ...frame(B, ["Program log: breaker: disarmed"])], message: message([{ program: EVIL, accounts: [RULE], data: new Uint8Array([1]) }, disarm]) },
    },
  });
  const events = await activity(URL, RULE, 12, rpc);
  expect(events.map((e) => [e.instruction, e.log.kind])).toEqual([["disarm", "disarm"]]);
});

test("activity: confirmed Breaker transactions only, newest first; arm carries its nonce, trip its delegate, failed ones flagged", async () => {
  const trip = await tripIx(7n);
  const rpc = fakeRpc({
    signatures: [
      { signature: "trip1", confirmationStatus: "finalized" },
      { signature: "pending", confirmationStatus: "processed" },
      { signature: "refused", confirmationStatus: "confirmed", err: { InstructionError: [0, { Custom: 7031 }] } },
      { signature: "arm7", confirmationStatus: "confirmed" },
    ],
    transactions: {
      trip1: { err: null, logs: tripLogs.logs, blockTime: 1_796_000_100, message: message([trip]) },
      refused: { err: { InstructionError: [0, { Custom: 7031 }] }, logs: frame(B, ["Program log: breaker: error 7031: buffer above threshold"], false), message: message([trip]) },
      arm7: { err: null, logs: frame(B, [armLog(7n)]), message: message([await armIx(7n)]) },
    },
  });
  const events = await activity(URL, RULE, 12, rpc);
  expect(events.map((e) => [rpc.name(e.signature), e.instruction, e.log.kind, e.failed])).toEqual([
    ["trip1", "trip", "trip", false],
    ["refused", "trip", "refused", true],
    ["arm7", "arm", "arm", false],
  ]);
  expect(events[2]!.nonce).toBe(7n);
  expect(events[0]!.delegate).toBe(trip.accounts[5]!);
  expect(rpc.methods.filter((m) => m === "getTransaction").length).toBe(3);
});

test("activity: each entry is bound to one arming, a trip by its delegate, an arm by its nonce", async () => {
  const rpc = fakeRpc({
    signatures: [
      { signature: "arm8", confirmationStatus: "confirmed" },
      { signature: "trip7", confirmationStatus: "confirmed" },
      { signature: "arm7", confirmationStatus: "confirmed" },
      { signature: "tripX", confirmationStatus: "confirmed" },
    ],
    transactions: {
      arm8: { err: null, logs: frame(B, [armLog(8n)]), message: message([await armIx(8n)]) },
      trip7: { err: null, logs: tripLogs.logs, message: message([await tripIx(7n)]) },
      arm7: { err: null, logs: frame(B, [armLog(7n)]), message: message([await armIx(7n)]) },
      tripX: { err: null, logs: tripLogs.logs, message: message([await tripIx(3n)]) },
    },
  });
  const bound = await bindArmings(await activity(URL, RULE, 12, rpc), TRADER);
  expect(bound.map((e) => [rpc.name(e.signature), e.arming])).toEqual([
    ["arm8", 8n],
    ["trip7", 7n],
    ["arm7", 7n],
    // An arming not among the entries read: unknown, never the current rule's.
    ["tripX", null],
  ]);
});

test("activity: the keeper's real trip on the validator (two ComputeBudget instructions first) is read from the third frame", async () => {
  const msg: FakeMessage = {
    accountKeys: keeperTrip.accountKeys,
    instructions: keeperTrip.instructions.map((ix) => ({ programIdIndex: ix.programIdIndex, accounts: ix.accounts, data: getBase58Decoder().decode(new Uint8Array(ix.data)) })),
  };
  const trip = keeperTrip.instructions[2]!;
  const rule = keeperTrip.accountKeys[trip.accounts[0]!]!;
  const rpc = fakeRpc({
    signatures: [{ signature: "real", confirmationStatus: "confirmed" }, { signature: "truncated", confirmationStatus: "confirmed" }],
    transactions: {
      real: { err: null, logs: keeperTrip.logs, message: msg },
      // Logs cut before Breaker's frame: still Breaker's trip, but no receipt values.
      truncated: { err: null, logs: [...keeperTrip.logs.slice(0, 4), "Log truncated"], message: msg },
    },
  });
  const events = await activity(URL, rule, 12, rpc);
  expect(events.map((e) => [rpc.name(e.signature), e.instruction, e.log.kind])).toEqual([
    ["real", "trip", "trip"],
    ["truncated", "trip", "other"],
  ]);
  const log = events[0]!.log;
  if (log.kind !== "trip") throw new Error("not a trip");
  expect([log.before.baseLots, log.after.baseLots, log.after.mmQuoteLots, log.after.ecQuoteLots]).toEqual([-5405n, 0n, 0n, 3_489_571_953n]);
  expect(events[0]!.delegate).toBe(keeperTrip.accountKeys[trip.accounts[5]!]!);
});

// C1 (review\i3\REVIEW-GESAMT.md): a signature from the RPC goes into href and link text on the activity page. An
// entry whose signature is not a Solana signature (intro.ts isSignature) is dropped before its transaction is read.
test("C1: activity drops an entry whose signature is not a Solana signature, and reads no transaction for it", async () => {
  const crafted = '5x"><img src=x onerror=alert(1)>';
  const good = fixtureSignature("arm7");
  const rpc = fakeRpc({
    rawSignatures: true,
    signatures: [
      { signature: crafted, confirmationStatus: "confirmed" },
      { signature: good, confirmationStatus: "confirmed" },
    ],
    transactions: {
      [crafted]: { err: null, logs: frame(B, [armLog(7n)]), message: message([await armIx(7n)]) },
      [good]: { err: null, logs: frame(B, [armLog(7n)]), message: message([await armIx(7n)]) },
    },
  });
  const events = await activity(URL, RULE, 12, rpc);
  expect(events.map((e) => e.signature)).toEqual([good]);
  expect(rpc.methods.filter((m) => m === "getTransaction").length).toBe(1);
});
