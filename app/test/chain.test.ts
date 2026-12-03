import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { getAddressEncoder } from "@solana/kit";
import vectors from "../../packages/core/test/vectors.json";
import tripLogs from "../../packages/core/test/trip-logs.json";
import { BPF_UPGRADEABLE_LOADER } from "../../packages/core/src/loader";
import { PHOENIX_PERP_ASSET_MAP } from "../../packages/core/src/phoenix";
import { BREAKER_PROGRAM_ID } from "../../packages/core/src/program-id";
import { activity, deployment, marketRisks, permissionFor, ruleOnChain } from "../src/chain";
import type { Transport } from "../src/rpc";

const URL = "https://rpc.example/secure";
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
const fromHex = (h: string) => new Uint8Array(Buffer.from(h, "hex"));

interface FakeAccount {
  data: Uint8Array;
  owner: string;
  executable?: boolean;
}

/** A JSON-RPC endpoint answering from fixed accounts, signatures and transactions. */
function fakeRpc(opts: {
  accounts?: Record<string, FakeAccount>;
  signatures?: { signature: string; confirmationStatus: string | null; err?: unknown }[];
  transactions?: Record<string, { err: unknown; logs: string[]; blockTime?: number }>;
}): Transport & { methods: string[] } {
  const methods: string[] = [];
  return {
    methods,
    sleep: async () => undefined,
    fetch: (async (_url: string, init: RequestInit) => {
      const { method, params } = JSON.parse(String(init.body)) as { method: string; params: unknown[] };
      methods.push(method);
      let result: unknown;
      if (method === "getAccountInfo") {
        const a = opts.accounts?.[params[0] as string];
        result = { context: { slot: 1 }, value: a ? { data: [b64(a.data), "base64"], owner: a.owner, executable: a.executable ?? false } : null };
      } else if (method === "getSignaturesForAddress") {
        result = (opts.signatures ?? []).map((s, i) => ({ slot: 100 - i, blockTime: 1_796_000_000 + i, err: s.err ?? null, ...s }));
      } else if (method === "getTransaction") {
        const t = opts.transactions?.[params[0] as string];
        result = t ? { slot: 1, blockTime: t.blockTime ?? null, meta: { err: t.err, logMessages: t.logs } } : null;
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

test("activity: confirmed Breaker transactions only, newest first, failed ones flagged", async () => {
  const rpc = fakeRpc({
    signatures: [
      { signature: "trip1", confirmationStatus: "finalized" },
      { signature: "pending", confirmationStatus: "processed" },
      { signature: "other", confirmationStatus: "confirmed" },
      { signature: "refused", confirmationStatus: "confirmed", err: { InstructionError: [1, { Custom: 7031 }] } },
    ],
    transactions: {
      trip1: { err: null, logs: tripLogs.logs, blockTime: 1_796_000_100 },
      other: { err: null, logs: ["Program 11111111111111111111111111111111 invoke [1]", "Program 11111111111111111111111111111111 success"] },
      refused: { err: { InstructionError: [1, { Custom: 7031 }] }, logs: ["Program log: breaker: error 7031: buffer above threshold"] },
    },
  });
  const events = await activity(URL, "Rule1111", 12, rpc);
  expect(events.map((e) => [e.signature, e.log.kind, e.failed])).toEqual([
    ["trip1", "trip", false],
    ["refused", "refused", true],
  ]);
  expect(rpc.methods.filter((m) => m === "getTransaction").length).toBe(3);
});
